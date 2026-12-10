"use server";

/**
 * 评价的服务端操作：
 *   saveReview   发布 / 修改评价：评价本身 → 个人排名 → 补充信息（分项、口味、菜、照片）
 *   deleteReview 删除自己的评价（排名、照片一起删除）
 * 都以当前用户身份执行，数据库 RLS 负责最终的权限检查；这里先把浏览器传来的数据逐项检查一遍。
 */
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  BUCKETS,
  type ComparisonInput,
  DIMENSIONS,
  DISH_VERDICTS,
  type DishInput,
  dishKey,
  MAX_COMMENT,
  MAX_DISHES,
  MAX_PHOTOS,
  normalizeDishName,
  one,
  PHOTO_BUCKET,
  type RankingInput,
  type ReviewInput,
  type ReviewPhotoInput,
  TASTE_DIMS,
  VERDICTS,
  WOULD_RETURN,
} from "@/lib/review";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ServerClient = Awaited<ReturnType<typeof createClient>>;
type DbError = { code?: string; message: string } | null;

export type SaveReviewResult = { error: "invalid" | "ranking" | "unknown" } | undefined;

export async function saveReview(raw: ReviewInput): Promise<SaveReviewResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "unknown" };

  const input = parseInput(raw, user.id);
  if (!input) return { error: "invalid" };
  const restaurantId = input.restaurantId;

  // 1) 我是不是已经评价过这家店？我最近在这家店打卡的那一餐？
  const [{ data: existing, error: exErr }, { data: visit }] = await Promise.all([
    supabase
      .from("reviews")
      .select("id, user_rankings(bucket)")
      .eq("restaurant_id", restaurantId)
      .eq("user_id", user.id)
      .maybeSingle(),
    // RLS：只会返回你是同桌的那几餐
    supabase
      .from("visits")
      .select("id, visited_on")
      .eq("restaurant_id", restaurantId)
      .order("visited_on", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (exErr) {
    console.error("[saveReview] lookup", exErr.code, exErr.message);
    return { error: "unknown" };
  }

  // 新评价、或者原来的排名丢了，都必须带上排名
  const hasRanking = Boolean(one(existing?.user_rankings));
  if (!input.ranking && (!existing || !hasRanking)) return { error: "invalid" };

  // 2) 评价本身：关联到最近一餐（日期也跟着那一餐）
  const fields = {
    would_return: input.wouldReturn,
    verdict: input.verdict,
    comment: input.comment || null,
    visit_id: visit?.id ?? null,
    ...(visit ? { visited_on: visit.visited_on } : {}),
  };

  let reviewId = existing?.id as string | undefined;
  let isNew = false;
  if (reviewId) {
    const error = await withVisitFallback(fields, (f) => supabase.from("reviews").update(f).eq("id", reviewId!));
    if (error) {
      console.error("[saveReview] update", error.code, error.message);
      return { error: "unknown" };
    }
  } else {
    const error = await withVisitFallback(fields, (f) =>
      supabase.from("reviews").insert({ id: input.reviewId, restaurant_id: restaurantId, user_id: user.id, visibility: "all_members", ...f }),
    );
    if (error) {
      console.error("[saveReview] insert", error.code, error.message);
      return { error: "unknown" };
    }
    reviewId = input.reviewId;
    isNew = true;
  }

  // 3) 个人排名（数据库函数会顺便重算你所有店的分数）
  if (input.ranking) {
    const { error } = await supabase.rpc("place_in_ranking", {
      p_review_id: reviewId,
      p_bucket: input.ranking.bucket,
      p_above_review_id: input.ranking.aboveReviewId,
      p_below_review_id: input.ranking.belowReviewId,
      p_comparisons: input.ranking.comparisons.map((c) => ({
        compared_review_id: c.comparedReviewId,
        result: c.result,
      })),
    });
    if (error) {
      console.error("[saveReview] ranking", error.code, error.message);
      // 新评价排名失败：撤销这条评价，避免出现"有评价没分数"
      if (isNew) await supabase.from("reviews").delete().eq("id", reviewId);
      return { error: "ranking" };
    }
  }

  // 4) 补充信息：每一项单独保存，某一项失败不影响评价本身（之后可以再编辑）
  const results = await Promise.all([
    replaceRows(
      supabase,
      "review_dimensions",
      reviewId,
      Object.entries(input.dimensions).map(([dimension, score_raw]) => ({ review_id: reviewId, dimension, score_raw })),
    ),
    replaceRows(
      supabase,
      "taste_tags",
      reviewId,
      Object.entries(input.tasteTags).map(([dimension, value]) => ({ review_id: reviewId, dimension, value })),
    ),
    saveDishes(supabase, user.id, restaurantId, reviewId, input.dishes),
    savePhotos(supabase, user.id, reviewId, input.photos),
  ]);
  const labels = ["dimensions", "taste", "dishes", "photos"];
  const failed = results.flatMap((err, i) => {
    if (!err) return [];
    console.error(`[saveReview] ${labels[i]}`, err.code, err.message);
    return [labels[i]];
  });

  // 评价过的店，自动从"想去"清单移除
  await supabase.from("wishlists").delete().eq("user_id", user.id).eq("restaurant_id", restaurantId);

  revalidatePath("/");
  revalidatePath("/wishlist");
  revalidatePath("/u/[id]", "page");
  revalidatePath(`/r/${restaurantId}`);
  redirect(`/r/${restaurantId}?reviewed=1${failed.length ? "&partial=1" : ""}`);
}

/** 删除自己对这家店的评价（排名、分项、照片记录会被数据库级联删除；照片文件在这里删） */
export async function deleteReview(restaurantId: string): Promise<{ error: "unknown" } | undefined> {
  if (!UUID.test(restaurantId)) return { error: "unknown" };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "unknown" };

  const { data: review } = await supabase
    .from("reviews")
    .select("id, photos(storage_path)")
    .eq("restaurant_id", restaurantId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (review) {
    const paths = ((review.photos ?? []) as { storage_path: string }[]).map((p) => p.storage_path);
    const { error } = await supabase.from("reviews").delete().eq("id", review.id);
    if (error) {
      console.error("[deleteReview]", error.code, error.message);
      return { error: "unknown" };
    }
    if (paths.length) {
      const { error: sErr } = await supabase.storage.from(PHOTO_BUCKET).remove(paths);
      if (sErr) console.error("[deleteReview] photos", sErr.message); // 文件残留不影响使用
    }
  }

  revalidatePath("/");
  revalidatePath("/u/[id]", "page");
  revalidatePath(`/r/${restaurantId}`);
  redirect(`/r/${restaurantId}`);
}

// ---------------------------------------------------------------------
// 保存各项补充信息
// ---------------------------------------------------------------------

/**
 * 写评价时，数据库会检查关联的那一餐（你必须在同桌里）。
 * 万一检查不通过（例如你刚退出了那一餐），就不关联，照样保存评价。
 */
async function withVisitFallback<F extends { visit_id: string | null }>(
  fields: F,
  write: (f: F) => PromiseLike<{ error: DbError }>,
): Promise<DbError> {
  const { error } = await write(fields);
  if (error?.message.includes("invalid_visit") && fields.visit_id) {
    return (await write({ ...fields, visit_id: null })).error;
  }
  return error;
}

/** 整组替换：先删掉这条评价原来的，再写入新的 */
async function replaceRows(
  supabase: ServerClient,
  table: "review_dimensions" | "taste_tags",
  reviewId: string,
  rows: Record<string, unknown>[],
): Promise<DbError> {
  const { error } = await supabase.from(table).delete().eq("review_id", reviewId);
  if (error || rows.length === 0) return error;
  return (await supabase.from(table).insert(rows)).error;
}

/** 菜：没有的先建（同一家店按名字去重），再写上你对每道菜的评价 */
async function saveDishes(
  supabase: ServerClient,
  userId: string,
  restaurantId: string,
  reviewId: string,
  dishes: DishInput[],
): Promise<DbError> {
  if (!dishes.length) return (await supabase.from("dish_ratings").delete().eq("review_id", reviewId)).error;

  const { error: upErr } = await supabase
    .from("dishes")
    .upsert(
      dishes.map((d) => ({ restaurant_id: restaurantId, name: d.name, created_by: userId })),
      { onConflict: "restaurant_id,name_key", ignoreDuplicates: true },
    );
  if (upErr) return upErr;

  const { data: rows, error: selErr } = await supabase
    .from("dishes")
    .select("id, name_key")
    .eq("restaurant_id", restaurantId)
    .in("name_key", dishes.map(d => dishKey(d.name)));
  if (selErr) return selErr;
  const idByKey = new Map((rows ?? []).map((r) => [r.name_key as string, r.id as string]));

  if (dishes.some(d => !idByKey.has(dishKey(d.name)))) return { message: "Dish lookup incomplete" };
  const ratings = dishes.map(d => ({ review_id: reviewId, dish_id: idByKey.get(dishKey(d.name))!, verdict: d.verdict }));
  const { error: ratingError } = await supabase.from("dish_ratings").upsert(ratings, { onConflict: "review_id,dish_id" });
  if (ratingError) return ratingError;
  const { error: removeError } = await supabase.from("dish_ratings").delete().eq("review_id", reviewId)
    .not("dish_id", "in", `(${ratings.map(r => r.dish_id).join(",")})`);
  if (removeError) return removeError;

  const categories = dishes.flatMap(d => d.categoryId ? [{
    dish_id: idByKey.get(dishKey(d.name))!, category_id: d.categoryId, tagged_by: userId,
  }] : []);
  const restaurantCategories = [...new Set(categories.map(c => c.category_id))]
    .map(category_id => ({ restaurant_id: restaurantId, category_id, tagged_by: userId }));
  const cuisines = [...new Set(dishes.flatMap(d => d.cuisineId ? [d.cuisineId] : []))]
    .map(cuisine_id => ({ review_id: reviewId, cuisine_id }));
  const tags = await Promise.all([
    categories.length ? supabase.from("dish_food_categories").upsert(categories, { ignoreDuplicates: true }) : null,
    restaurantCategories.length ? supabase.from("restaurant_food_categories").upsert(restaurantCategories, { ignoreDuplicates: true }) : null,
    cuisines.length ? supabase.from("review_cuisines").upsert(cuisines, { ignoreDuplicates: true }) : null,
  ]);
  return tags.find(result => result?.error)?.error ?? null;
}

/** 照片：文件已经由浏览器上传好了，这里只登记 / 删除记录 */
async function savePhotos(
  supabase: ServerClient,
  userId: string,
  reviewId: string,
  photos: ReviewPhotoInput[],
): Promise<DbError> {
  const { data: current, error } = await supabase.from("photos").select("id, storage_path").eq("review_id", reviewId);
  if (error) return error;

  const keep = new Set(photos.map((p) => p.path));
  const had = new Set((current ?? []).map((p) => p.storage_path as string));
  const removed = (current ?? []).filter((p) => !keep.has(p.storage_path));
  const added = photos.map((p, i) => ({ ...p, sortOrder: i })).filter((p) => !had.has(p.path));

  if (removed.length) {
    const { error: delErr } = await supabase
      .from("photos")
      .delete()
      .in(
        "id",
        removed.map((p) => p.id),
      );
    if (delErr) return delErr;
    const { error: sErr } = await supabase.storage.from(PHOTO_BUCKET).remove(removed.map((p) => p.storage_path));
    if (sErr) console.error("[saveReview] remove photo files", sErr.message); // 文件残留不影响显示
  }
  if (added.length) {
    const { error: insErr } = await supabase.from("photos").insert(
      added.map((p) => ({
        review_id: reviewId,
        user_id: userId,
        storage_path: p.path,
        width: p.width,
        height: p.height,
        sort_order: p.sortOrder,
      })),
    );
    if (insErr) return insErr;
  }
  return null;
}

// ---------------------------------------------------------------------
// 检查浏览器传来的数据（不合格的整体拒绝，或者忽略那一项）
// ---------------------------------------------------------------------

function parseInput(raw: unknown, userId: string): ReviewInput | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isUuid(r.restaurantId) || !isUuid(r.reviewId)) return null;

  const ranking = parseRanking(r.ranking);
  if (ranking === undefined) return null;

  return {
    restaurantId: r.restaurantId,
    reviewId: r.reviewId,
    ranking,
    wouldReturn: pick(WOULD_RETURN, r.wouldReturn),
    verdict: pick(VERDICTS, r.verdict),
    comment: typeof r.comment === "string" ? r.comment.trim().slice(0, MAX_COMMENT) : "",
    dimensions: intMap(DIMENSIONS, r.dimensions, 1, 5),
    tasteTags: intMap(TASTE_DIMS, r.tasteTags, 0, 4),
    dishes: parseDishes(r.dishes),
    photos: parsePhotos(r.photos, userId),
  };
}

/** null = 保留原排名；undefined = 数据不合格 */
function parseRanking(value: unknown): RankingInput | null | undefined {
  if (value === null) return null;
  if (!value || typeof value !== "object") return undefined;
  const v = value as Record<string, unknown>;
  const bucket = pick(BUCKETS, v.bucket);
  const above = v.aboveReviewId ?? null;
  const below = v.belowReviewId ?? null;
  if (!bucket || (above !== null && !isUuid(above)) || (below !== null && !isUuid(below))) return undefined;
  if (!Array.isArray(v.comparisons) || v.comparisons.length > 10) return undefined;
  const comparisons: ComparisonInput[] = [];
  for (const c of v.comparisons as Record<string, unknown>[]) {
    const result = c?.result;
    if (!c || !isUuid(c.comparedReviewId) || (result !== "better" && result !== "worse")) return undefined;
    comparisons.push({ comparedReviewId: c.comparedReviewId, result });
  }
  return { bucket, aboveReviewId: above as string | null, belowReviewId: below as string | null, comparisons };
}

function parseDishes(value: unknown): DishInput[] {
  if (!Array.isArray(value)) return [];
  const byKey = new Map<string, DishInput>();
  for (const d of value.slice(0, MAX_DISHES * 2) as Record<string, unknown>[]) {
    const name = typeof d?.name === "string" ? normalizeDishName(d.name) : "";
    const verdict = pick(DISH_VERDICTS, d?.verdict);
    if (name && verdict) byKey.set(dishKey(name), {
      name, verdict, categoryId: tagId(d.categoryId), cuisineId: tagId(d.cuisineId),
    });
  }
  return [...byKey.values()].slice(0, MAX_DISHES);
}

function tagId(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 32767 ? value : undefined;
}

/** 照片路径必须在你自己的文件夹里：{你的id}/{评价id}/{随机id}.webp */
function parsePhotos(value: unknown, userId: string): ReviewPhotoInput[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: ReviewPhotoInput[] = [];
  for (const p of value as Record<string, unknown>[]) {
    const path = typeof p?.path === "string" ? p.path : "";
    const rest = path.startsWith(`${userId}/`) ? path.slice(userId.length + 1) : "";
    if (!/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.webp$/i.test(rest) || seen.has(path)) continue;
    seen.add(path);
    out.push({ path, width: dimension(p.width), height: dimension(p.height) });
    if (out.length >= MAX_PHOTOS) break;
  }
  return out;
}

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

function pick<T extends string>(allowed: readonly T[], value: unknown): T | null {
  return typeof value === "string" && (allowed as readonly string[]).includes(value) ? (value as T) : null;
}

function intMap<K extends string>(keys: readonly K[], value: unknown, min: number, max: number) {
  const out: Partial<Record<K, number>> = {};
  if (!value || typeof value !== "object") return out;
  for (const k of keys) {
    const v = (value as Record<string, unknown>)[k];
    if (Number.isInteger(v) && (v as number) >= min && (v as number) <= max) out[k] = v as number;
  }
  return out;
}

function dimension(value: unknown): number | null {
  return Number.isInteger(value) && (value as number) > 0 && (value as number) < 20000 ? (value as number) : null;
}
