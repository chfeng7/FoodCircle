/**
 * 餐厅详情页：/r/{餐厅id}
 *   - 照片：你能看到的评价里的照片，左右滑，点开看大图
 *   - 店名、城市、价位、菜系 / 食物类别、地址；在地图 App 中打开、分享
 *   - 分数概况：平均分、圈子分和城市排名、档位分布、必吃 / 踩雷 / 会再去
 *     盲评中（你去过但还没评价）只显示 🔒：别人的分数、评论、照片都看不到（由数据库 RLS 保证）
 *   - 写评价 / 修改我的评价、想去
 *   - 菜品口碑、分项评分、口味标签（汇总你能看到的评价，计算见 src/lib/restaurant-stats.ts）
 *   - 我的评价、朋友们的评价（好友的排在前面）
 *   - 打卡、我的打卡记录
 */
import { PAGE_SIZE, readPages } from "@/lib/read-pages";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Avatar } from "@/components/Avatar";
import { CheckInForm, JoinMealForm } from "@/components/CheckInForm";
import { type GalleryPhoto, PhotoGallery } from "@/components/PhotoGallery";
import { requireMember } from "@/lib/auth";
import { mapsClientConfig } from "@/lib/maps-server";
import { amapUrl, googleMapsUrl } from "@/lib/places";
import { type StatsReview, summarizeReviews } from "@/lib/restaurant-stats";
import {
  type Bucket,
  type Dimension,
  type DishVerdict,
  one,
  PHOTO_BUCKET,
  priceLabel,
  type TasteDim,
  type Verdict,
  type WouldReturn,
} from "@/lib/review";
import { createClient } from "@/lib/supabase/server";
import type { Restaurant, RestaurantPin } from "@/lib/types";
import { type CircleInfo, DishSection, RatingSection, ScoreSummary } from "./RestaurantSections";
import { ReviewCard, type ReviewCardData } from "./ReviewCard";
import { ShareButton } from "./ShareButton";
import { DeletePlaceButton } from "./DeletePlaceButton";
import { WishlistButton } from "./WishlistButton";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

/** Supabase 嵌套查询的一对一关系：有时是对象，有时是数组（用 one() 取出来） */
type Embedded<T> = T | T[] | null;

type VisitRow = {
  id: string;
  visited_on: string;
  visit_participants: { user_id: string; profiles: { nickname: string; avatar_url: string | null } | null }[];
};

type MealCard = {
  id: string;
  score: number;
  published_at: string;
  visited_on: string;
  comment: string | null;
  photos: { path: string }[];
  hearted_dishes: string[];
};

type ReviewRow = {
  created_at: string;
  id: string;
  user_id: string;
  would_return: WouldReturn | null;
  verdict: Verdict | null;
  price_tier: number | null;
  comment: string | null;
  visited_on: string;
  profiles: Embedded<{ nickname: string; avatar_url: string | null }>;
  user_rankings: Embedded<{ bucket: Bucket; score_raw: number | null; rank_overall: number | null }>;
  photos: { storage_path: string; sort_order: number }[];
  dish_ratings: { verdict: DishVerdict; dishes: Embedded<{ id: string; name: string }> }[];
  taste_tags: { dimension: TasteDim; value: number }[];
  review_dimensions: { dimension: Dimension; score_raw: number }[];
  review_cuisines: { cuisines: Embedded<{ id: number; name_zh: string; name_en: string }> }[];
};

type FoodCategoryRow = {
  food_categories: Embedded<{ id: number; name_zh: string; name_en: string; emoji: string | null; sort_order: number }>;
};

/** 数据库函数 circle_rankings 返回的一行（只用到这些字段） */
type CircleRow = {
  rank: number | null;
  restaurant_id: string;
  reviewer_count: number;
  circle_score: number | string | null;
  is_blind: boolean;
};

// 每条评价连同它的排名、照片、菜、口味、分项评分、菜系一起查（只会返回你有权看到的评价）
const REVIEW_FIELDS = [
  "id, created_at, user_id, would_return, verdict, price_tier, comment, visited_on",
  "profiles!reviews_user_id_fkey(nickname, avatar_url)",
  "user_rankings(bucket, score_raw, rank_overall)",
  "photos(storage_path, sort_order)",
  "dish_ratings(verdict, dishes(id, name))",
  "taste_tags(dimension, value)",
  "review_dimensions(dimension, score_raw)",
  "review_cuisines(cuisines(id, name_zh, name_en))",
].join(", ");

export default async function RestaurantPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ checkedIn?: string; reviewed?: string; partial?: string; visit?: string }>;
}) {
  const { id } = await params;
  const { checkedIn, reviewed, partial, visit: requestedVisit } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();

  const { user } = await requireMember();
  const [t, tr, locale] = await Promise.all([getTranslations("restaurant"), getTranslations("review"), getLocale()]);
  const supabase = await createClient();

  const [
    { data: restaurant },
    { data: pin },
    { data: visits },
    { data: wish },
    { data: reviewRows, error: reviewError },
    { data: categoryRows },
    { data: joinableMeals },
    mealCards,
    ownMeals,
    { data: mealSummary },
    { data: personalMealScore },
  ] = await Promise.all([
    supabase.from("restaurants").select("*").eq("id", id).maybeSingle(),
    supabase.from("restaurant_pins").select("*").eq("id", id).maybeSingle(),
    // 只会返回你是同桌的那几餐（RLS）
    supabase
      .from("visits")
      .select(
        "id, visited_on, visit_participants(user_id, profiles!visit_participants_user_id_fkey(nickname, avatar_url))",
      )
      .eq("restaurant_id", id)
      .order("visited_on", { ascending: false }),
    supabase.from("wishlists").select("restaurant_id").eq("restaurant_id", id).eq("user_id", user.id).maybeSingle(),
    readPages((after) => {
      const query = supabase.from("reviews").select(REVIEW_FIELDS)
        .eq("restaurant_id", id).order("id").limit(PAGE_SIZE);
      if (after) query.gt("id", after);
      return query.overrideTypes<ReviewRow[], { merge: false }>();
    }),
    // 店的食物类别（面、火锅……），所有成员都能看到
    supabase
      .from("restaurant_food_categories")
      .select("food_categories(id, name_zh, name_en, emoji, sort_order)")
      .eq("restaurant_id", id),
    supabase.rpc("joinable_meals", { p_restaurant: id }),
    readPages((after) => {
      const query = supabase.from("meal_review_cards")
        .select("id, score, published_at, visited_on, comment, photos, hearted_dishes")
        .eq("restaurant_id", id).order("id").limit(PAGE_SIZE);
      if (after) query.gt("id", after);
      return query.overrideTypes<MealCard[], { merge: false }>();
    }),
    readPages((after) => {
      const query = supabase.from("meal_reviews").select("id, visit_id")
        .eq("restaurant_id", id).eq("user_id", user.id).order("id").limit(PAGE_SIZE);
      if (after) query.gt("id", after);
      return query.overrideTypes<{ id: string; visit_id: string }[], { merge: false }>();
    }),
    supabase.from("meal_score_summary").select("avg_score,diner_count,visit_count").eq("restaurant_id", id).maybeSingle(),
    supabase.rpc("personal_meal_score", { p_restaurant_id: id }),
  ]);
  if (reviewError) console.error("[RestaurantPage] reviews", reviewError.code, reviewError.message);

  if (!restaurant) notFound();
  const r = restaurant as Restaurant;
  const p = pin as RestaurantPin | null;
  const myVisits = (visits ?? []) as unknown as VisitRow[];
  const rows = (reviewRows ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const zh = locale === "zh";
  const meals = (mealCards.data ?? []).sort((a, b) => b.published_at.localeCompare(a.published_at));
  const myReviewIds = new Set(ownMeals.data?.map(m => m.id));
  const reviewedVisits = new Set(ownMeals.data?.map(m => m.visit_id));
  const focusVisit = myVisits.find(v => v.id === requestedVisit);
  const reviewHref = `/r/${id}/review${focusVisit ? `?visit=${focusVisit.id}` : ""}`;
  const place = r.city_name || countryName(r.country_code, zh);
  const { googleKey, amapKey } = mapsClientConfig();
  const googleOn = Boolean(googleKey);
  const amapOn = Boolean(amapKey);

  // 照片换成签名网址、查圈子榜：两件事互不依赖，同时做
  const [urlByPath, circle] = await Promise.all([
    signPhotos(
      supabase,
      [...rows.flatMap(row => row.photos.map(ph => ph.storage_path)), ...meals.flatMap(m => m.photos.map(p => p.path))],
    ),
    getCircleInfo(supabase, r, place),
  ]);

  // ---------- 汇总 ----------
  const stats = summarizeReviews(rows.map(toStatsReview));
  const tags = [
    ...stats.cuisines.slice(0, 3).map((c) => (zh ? c.nameZh : c.nameEn)),
    ...(categoryRows ?? [])
      .flatMap((row) => {
        const category = one((row as FoodCategoryRow).food_categories);
        return category ? [category] : [];
      })
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((c) => `${c.emoji ?? ""} ${zh ? c.name_zh : c.name_en}`.trim()),
  ];
  const meta = [place, priceLabel(p?.typical_price_tier)].filter(Boolean);

  // ---------- 评价卡片 ----------
  const cards = rows.map((row): ReviewCardData => {
    const ranking = one(row.user_rankings);
    const author = one(row.profiles);
    const name = row.user_id === user.id ? tr("me") : tr("anonymous");
    return {
      id: row.id,
      userId: row.user_id,
      author: row.user_id === user.id ? author : null,
      bucket: ranking?.bucket ?? null,
      score: ranking?.score_raw ?? null,
      rank: ranking?.rank_overall ?? null,
      wouldReturn: row.would_return,
      verdict: row.verdict,
      priceTier: row.price_tier,
      comment: row.comment,
      visitedOn: row.visited_on,
      dishes: row.dish_ratings.flatMap((d) => {
        const dish = one(d.dishes);
        return dish ? [{ name: dish.name, verdict: d.verdict }] : [];
      }),
      photos: [...row.photos]
        .sort((a, b) => a.sort_order - b.sort_order)
        .flatMap((ph): GalleryPhoto[] => {
          const url = urlByPath.get(ph.storage_path);
          return url ? [{ url, caption: `${name} · ${row.visited_on}` }] : [];
        }),
    };
  });
  const mine = cards.find((c) => c.userId === user.id) ?? null;
  const others = cards.filter(c => c.userId !== user.id);
  const gallery = cards.flatMap((c) => c.photos);

  return (
    <main className="flex flex-col gap-5 pt-4 pb-8">
      {checkedIn && (
        <p className="rounded-2xl bg-basil/10 px-4 py-3 text-sm font-semibold text-basil">✓ {t("checkedIn")}</p>
      )}
      {reviewed && (
        <div className="rounded-2xl bg-basil/10 px-4 py-3 text-sm text-basil">
          <p className="font-semibold">✓ {t("reviewed")}</p>
        </div>
      )}
      {partial && (
        <p role="alert" className="rounded-2xl bg-saffron/15 px-4 py-3 text-sm">
          {t("partialSave")}
        </p>
      )}

      {/* 照片（左右滑） */}
      {gallery.length > 0 && <PhotoGallery photos={gallery} layout="strip" />}

      <header>
        <h1 className="text-2xl font-bold">{r.name}</h1>
        {meta.length > 0 && <p className="mt-1 text-sm text-ink-soft">{meta.join(" · ")}</p>}
        {tags.length > 0 && (
          <ul className="mt-2 flex flex-wrap gap-1.5">
            {tags.map((tag) => (
              <li key={tag} className="rounded-full border border-line bg-paper px-2.5 py-0.5 text-xs">
                {tag}
              </li>
            ))}
          </ul>
        )}
        {r.formatted_address && <p className="mt-2 text-sm text-ink-soft">{r.formatted_address}</p>}
        {/* 在地图 App 中打开：店自己那家地图的链接总是显示；另一家只在启用了时显示 */}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm font-semibold text-tomato">
          {(r.place_provider !== "google" || amapOn) && (
            <a href={amapUrl(r)} target="_blank" rel="noopener noreferrer">
              {t("openInAmap")} ↗
            </a>
          )}
          {(r.place_provider === "google" || googleOn) && (
            <a href={googleMapsUrl(r)} target="_blank" rel="noopener noreferrer">
              {t("openInGoogle")} ↗
            </a>
          )}
          <ShareButton title={r.name} />
        </div>
      </header>

      {mealSummary && (
        <section className="rounded-[var(--radius-card)] border border-line bg-paper p-5">
          <h2 className="text-sm font-semibold">{t("mealAverage")}</h2>
          <p className="mt-1 text-4xl font-bold tabular-nums text-tomato">
            {Number(mealSummary.avg_score).toFixed(1)}
          </p>
          <p className="mt-1 text-sm text-ink-soft">{t("mealSample", { diners: mealSummary.diner_count, visits: mealSummary.visit_count })}</p>
          {personalMealScore != null && <p className="mt-2 text-sm font-medium">{t("personalMealScore", { score: Number(personalMealScore).toFixed(1) })}</p>}
        </section>
      )}
      {(rows.length > 0 || (!meals.length && !myVisits.length)) && <ScoreSummary pin={p} stats={stats} circle={circle} />}

      {/* 操作 */}
      <div className="flex gap-3">
        <Link
          href={reviewHref}
          className="flex-1 rounded-full bg-tomato py-3 text-center font-semibold text-paper active:bg-tomato-dark"
        >
          {t("mealReviewAction")}
        </Link>
        {!mine && !myReviewIds.size && <WishlistButton restaurantId={r.id} initial={Boolean(wish)} />}
      </div>

      <DishSection dishes={stats.dishes} />
      <RatingSection stats={stats} />

      {meals.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold">{t("mealReviews")}</h2>
          {meals.map(m => {
            const photos = m.photos.flatMap(photo => {
              const url = urlByPath.get(photo.path);
              return url ? [{ url, caption: m.visited_on }] : [];
            });
            return <article key={m.id} className="space-y-2 rounded-[var(--radius-card)] border border-line bg-paper p-4">
              <header className="flex items-center justify-between gap-3">
                <div><p className="font-semibold">{myReviewIds.has(m.id) ? tr("me") : tr("anonymous")}</p>
                  <time className="text-xs text-ink-soft" dateTime={m.visited_on}>{m.visited_on}</time></div>
                <span className="font-bold text-tomato">★ {Number(m.score).toFixed(1)}</span>
              </header>
              {m.hearted_dishes.length > 0 && <p className="text-sm">{t("likedDishes")} · {m.hearted_dishes.join(zh ? "、" : ", ")}</p>}
              {m.comment && <p className="whitespace-pre-line break-words">{m.comment}</p>}
              {photos.length > 0 && <PhotoGallery photos={photos} />}
            </article>;
          })}
        </section>
      )}

      {/* 我的评价 */}
      {mine && (
        <section>
          <h2 className="mb-2 font-bold">{t("myReview")}</h2>
          <ReviewCard review={mine} mine />
        </section>
      )}

      {/* 朋友们的评价（盲评中看不到） */}
      {others.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold">{t("friendsReviews", { count: others.length })}</h2>
          <div className="flex flex-col gap-3">
            {others.map((c) => (
              <ReviewCard key={c.id} review={c} />
            ))}
          </div>
        </section>
      )}

      {joinableMeals?.length > 0 && (
        <section className="space-y-3 rounded-[var(--radius-card)] border border-line bg-paper p-4">
          <h2 className="font-semibold">{t("friendsMeals")}</h2>
          {joinableMeals.map((meal: { visit_id: string; host_name: string; visited_on: string }) => (
            <JoinMealForm key={meal.visit_id} restaurantId={r.id} meal={meal} />
          ))}
        </section>
      )}
      <details className="rounded-[var(--radius-card)] border border-line bg-paper p-4">
        <summary className="cursor-pointer font-semibold">📍 {t("checkIn")}</summary>
        <div className="mt-4">
          <CheckInForm restaurantId={r.id} canShare={Array.isArray(joinableMeals)} />
        </div>
      </details>

      {/* 我的打卡记录 */}
      {myVisits.length > 0 && (
        <section>
          <h2 className="mb-2 font-bold">{t("myVisits")}</h2>
          <ul className="flex flex-col gap-2">
            {myVisits.map((v) => (
              <li key={v.id} className="flex items-center justify-between rounded-2xl bg-paper px-4 py-3">
                <Link className="text-sm font-semibold text-tomato-dark" href={`/r/${id}/review?visit=${v.id}`}>
                  {v.visited_on} · {t(reviewedVisits.has(v.id) ? "viewMeal" : "rateMeal")}
                </Link>
                <span className="flex -space-x-2">
                  {v.visit_participants.map((vp) => (
                    <Avatar
                      key={vp.user_id}
                      src={vp.profiles?.avatar_url}
                      name={vp.profiles?.nickname}
                      size={28}
                      className="ring-2 ring-paper"
                    />
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {r.created_by === user.id && <DeletePlaceButton id={r.id} name={r.name} />}
    </main>
  );
}

/** 一条评价 → 汇总要用的格式 */
function toStatsReview(row: ReviewRow): StatsReview {
  return {
    bucket: one(row.user_rankings)?.bucket ?? null,
    dishes: row.dish_ratings.flatMap((d) => {
      const dish = one(d.dishes);
      return dish ? [{ id: dish.id, name: dish.name, verdict: d.verdict }] : [];
    }),
    taste: row.taste_tags,
    dimensions: row.review_dimensions.map((d) => ({ dimension: d.dimension, score: d.score_raw })),
    cuisines: row.review_cuisines.flatMap((rc) => {
      const c = one(rc.cuisines);
      return c ? [{ id: c.id, nameZh: c.name_zh, nameEn: c.name_en }] : [];
    }),
  };
}

/** 照片在私有存储桶里：一次性换成 1 小时有效的签名网址 */
async function signPhotos(supabase: ServerClient, paths: string[]): Promise<Map<string, string>> {
  if (paths.length === 0) return new Map();
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(paths, 60 * 60);
  if (error) console.error("[RestaurantPage] photos", error.message);
  return new Map((data ?? []).flatMap((s) => (s.path && s.signedUrl ? [[s.path, s.signedUrl] as const] : [])));
}

/**
 * 圈子榜里这家店的分数和名次（和同城市的店比；店没有城市时和同国家的比）。
 * 不到 3 人评价、或者你盲评中 → null（页面显示"3 人以上评价后才有圈子分"或 🔒）。
 */
async function getCircleInfo(supabase: ServerClient, r: Restaurant, place: string): Promise<CircleInfo | null> {
  const { data, error } = await supabase.rpc("circle_rankings", {
    p_country: r.country_code,
    p_city: r.city_name || null,
    p_limit: 200,
  });
  if (error) {
    console.error("[RestaurantPage] circle_rankings", error.code, error.message);
    return null;
  }
  const ranked = ((data ?? []) as CircleRow[]).filter((row) => row.rank != null && row.circle_score != null);
  const row = ranked.find((x) => x.restaurant_id === r.id);
  if (!row || row.is_blind) return null;
  return {
    score: Number(row.circle_score),
    rank: row.rank!,
    total: ranked.length,
    reviewers: row.reviewer_count,
    place,
  };
}

/** 国家代码 → 名字（如 CN → 中国） */
function countryName(code: string, zh: boolean): string {
  try {
    return new Intl.DisplayNames([zh ? "zh-CN" : "en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}
