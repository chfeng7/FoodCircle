import { PAGE_SIZE, readPages } from "@/lib/read-pages";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { Avatar } from "@/components/Avatar";
import { requireMember } from "@/lib/auth";
import { isCountryCode } from "@/lib/countries";
import { BUCKET_EMOJI, type Bucket, formatScore, one, type Verdict } from "@/lib/review";
import { createClient } from "@/lib/supabase/server";
import type { RestaurantPin } from "@/lib/types";
import { FootprintMap, ProfileRanking, type RankedPlace } from "./ProfileSections";

type Embedded<T> = T | T[] | null;
type DictionaryItem = { id: number; name_zh: string; name_en: string };
type Place = Pick<RestaurantPin, "id" | "place_provider" | "place_id" | "name" | "formatted_address" | "lat" | "lng" | "country_code" | "city_name">;
type PlaceWithCategories = Place & { restaurant_food_categories: { food_categories: Embedded<DictionaryItem> }[] };
type Ranking = { bucket: Bucket; score_raw?: number | null; rank_overall: number | null };
type ReviewRow = {
  id: string;
  visited_on: string;
  comment: string | null;
  verdict: Verdict | null;
  restaurants: Embedded<PlaceWithCategories>;
  user_rankings: Embedded<Ranking>;
  review_cuisines: { cuisines: Embedded<DictionaryItem> }[];
};
type PreferenceRow = { food_categories: Embedded<DictionaryItem & { emoji: string | null }> };
type MealRow = { id: string; visit_id: string; restaurant_id: string; visited_on: string; published_at: string; score: number; restaurants: Embedded<{ name: string }> };

const PLACE_FIELDS = "id, place_provider, place_id, name, formatted_address, lat, lng, country_code, city_name";

export default async function ProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) notFound();

  const { profile: viewer } = await requireMember();
  const mine = viewer.id === id.toLowerCase();
  const supabase = await createClient();
  const [t, tr, locale, member] = await Promise.all([
    getTranslations("profilePage"),
    getTranslations("review"),
    getLocale(),
    mine
      ? Promise.resolve(viewer)
      : supabase.from("profiles").select("id, nickname, avatar_url, home_city_name, home_country_code")
        .eq("id", id).maybeSingle().then(({ data, error }) => {
          if (error) throw error;
          return data;
        }),
  ]);
  if (!member) notFound();

  // Scores depend on the number of reviews in the whole tier, including ones other members cannot see.
  const rankingFields = mine ? "bucket, score_raw, rank_overall" : "bucket, rank_overall";
  const reviewFields = `id, visited_on, comment, verdict,
    restaurants(${PLACE_FIELDS}, restaurant_food_categories(food_categories(id, name_zh, name_en))),
    user_rankings(${rankingFields}), review_cuisines(cuisines(id, name_zh, name_en))`;

  // Read the target's reviews as the viewer so visibility and blind-review policies apply before any ranking or map data is built.
  const [reviews, visits, preferences, mealReviews] = await Promise.all([
    readPages((after) => {
      const query = supabase.from("reviews").select(reviewFields).eq("user_id", member.id).order("id").limit(PAGE_SIZE);
      if (!mine) query.neq("visibility", "all_members");
      if (after) query.gt("id", after);
      return query.overrideTypes<ReviewRow[], { merge: false }>();
    }),
    // Check-ins without reviews are private. The owner can see their own visits as allowed by RLS.
    mine ? readPages((after) => {
      const query = supabase.from("visits").select(`id, restaurants(${PLACE_FIELDS})`).order("id").limit(PAGE_SIZE);
      if (after) query.gt("id", after);
      return query.overrideTypes<{ id: string; restaurants: Embedded<Place> }[], { merge: false }>();
    }) : null,
    supabase.from("user_food_preferences").select("food_categories(id, name_zh, name_en, emoji)")
      .eq("user_id", member.id).gt("affinity", 0).order("affinity", { ascending: false }).order("category_id")
      .overrideTypes<PreferenceRow[], { merge: false }>(),
    mine ? readPages(after => {
      const query = supabase.from("meal_reviews").select("id, visit_id, restaurant_id, visited_on, published_at, score, restaurants(name)")
        .eq("user_id", member.id).order("id").limit(PAGE_SIZE);
      if (after) query.gt("id", after);
      return query.overrideTypes<MealRow[], { merge: false }>();
    }) : null,
  ]);
  for (const [section, result] of Object.entries({ reviews, visits, preferences })) {
    if (result?.error) console.error(`[ProfilePage] ${section}`, result.error.code, result.error.message);
  }

  const displayNames = new Intl.DisplayNames([locale], { type: "region" });
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  const meals = (mealReviews?.data ?? []).sort((a, b) => b.visited_on.localeCompare(a.visited_on) || b.published_at.localeCompare(a.published_at));
  const countryName = (code: string | null) => isCountryCode(code) ? displayNames.of(code) ?? code : code;
  const localize = (item: DictionaryItem) => ({ id: String(item.id), name: locale === "zh" ? item.name_zh : item.name_en });
  const memberCity = [member.home_city_name, countryName(member.home_country_code)].filter(Boolean).join(" · ");

  const reviewPlaces = (reviews.data ?? [])
    .flatMap((review) => {
      const place = one(review.restaurants);
      return place ? [{ review, place, ranking: one(review.user_rankings) }] : [];
    })
    .sort((a, b) => b.review.visited_on.localeCompare(a.review.visited_on));
  const rankedPlaces: RankedPlace[] = reviewPlaces
    .flatMap(({ review, place, ranking }) => ranking ? [{ review, place, ranking }] : [])
    .sort((a, b) => (a.ranking.rank_overall ?? Number.MAX_SAFE_INTEGER) - (b.ranking.rank_overall ?? Number.MAX_SAFE_INTEGER))
    .map(({ review, place, ranking }) => {
      const city = place.city_name?.trim();
      const country = countryName(place.country_code);
      return {
        id: place.id,
        name: place.name,
        location: {
          id: `${place.country_code}:${city?.toLowerCase() ?? ""}`,
          name: [city, country].filter(Boolean).join(" · "),
        },
        cuisines: review.review_cuisines.flatMap((row) => {
          const item = one(row.cuisines);
          return item ? [localize(item)] : [];
        }),
        categories: place.restaurant_food_categories.flatMap((row) => {
          const item = one(row.food_categories);
          return item ? [localize(item)] : [];
        }),
        bucket: ranking.bucket,
        score: mine ? ranking.score_raw ?? null : null,
      };
    });

  const footprintPlaces = new Map<string, Place>();
  for (const { place } of reviewPlaces) footprintPlaces.set(place.id, place);
  for (const visit of visits?.data ?? []) {
    const place = one(visit.restaurants);
    if (place) footprintPlaces.set(place.id, place);
  }
  const footprints: RestaurantPin[] = [...footprintPlaces.values()].map((place) => ({
    id: place.id,
    place_provider: place.place_provider,
    place_id: place.place_id,
    name: place.name,
    formatted_address: place.formatted_address,
    lat: place.lat,
    lng: place.lng,
    country_code: place.country_code,
    city_name: place.city_name,
    review_count: 0,
    avg_score: null,
    must_eat_count: 0,
    avoid_count: 0,
    return_pct: null,
    typical_price_tier: null,
    last_reviewed_at: null,
    is_blind: false,
    reviewed_by_me: false,
  }));
  const foods = (preferences.data ?? []).flatMap((row) => {
    const food = one(row.food_categories);
    return food ? [{ ...localize(food), emoji: food.emoji }] : [];
  });

  return (
    <main className="flex flex-col gap-7 pt-5 pb-8">
      <header className="flex flex-col gap-4 rounded-[var(--radius-card)] border border-line bg-paper p-4">
        <div className="flex items-center gap-3">
          <Avatar src={member.avatar_url} name={member.nickname} size={64} />
          <div className="min-w-0 flex-1">
            <h1 className="break-words text-2xl font-bold">{member.nickname}</h1>
            {memberCity && <p className="text-sm text-ink-soft">{memberCity}</p>}
          </div>
          {mine && <Link href="/settings" className="shrink-0 rounded-full border border-line px-3 py-1.5 text-sm font-semibold">{t("edit")}</Link>}
        </div>
        {foods.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-ink-soft">{t("favoriteFoods")}</span>
            {foods.map((food) => <span key={food.id} className="rounded-full bg-cream px-2.5 py-1 text-sm">{food.emoji} {food.name}</span>)}
          </div>
        )}
      </header>

      {meals.length > 0 && <section className="space-y-2">
        <h2 className="text-lg font-bold">{t("myMealReviews")}</h2>
        <ul className="divide-y divide-line rounded-[var(--radius-card)] border border-line bg-paper">
          {meals.map(m => <li key={m.id}>
            <Link href={`/r/${m.restaurant_id}/review?visit=${m.visit_id}`} className="flex items-center justify-between gap-3 px-4 py-3">
              <span className="min-w-0"><span className="block truncate font-semibold">{one(m.restaurants)?.name}</span>
                <time className="text-xs text-ink-soft" dateTime={m.visited_on}>{date.format(new Date(`${m.visited_on}T00:00:00Z`))}</time></span>
              <span className="shrink-0 font-bold text-tomato">★ {Number(m.score).toFixed(1)} / 5</span>
            </Link>
          </li>)}
        </ul>
      </section>}

      {(rankedPlaces.length > 0 || reviews.error) && <section aria-labelledby="profile-ranking" className="flex flex-col gap-3">
        <h2 id="profile-ranking" className="text-lg font-bold">{t("ranking")}</h2>
        {reviews.error ? <p className="text-sm text-ink-soft">{t("loadError")}</p> : <ProfileRanking places={rankedPlaces} />}
      </section>}

      <section aria-labelledby="profile-footprints" className="flex flex-col gap-3">
        <h2 id="profile-footprints" className="text-lg font-bold">{t("footprints")}</h2>
        {(visits?.error || reviews.error) && <p className="text-sm text-ink-soft">{t("loadError")}</p>}
        {((!visits?.error && !reviews.error) || footprints.length > 0) && <FootprintMap pins={footprints} />}
      </section>

      {(reviewPlaces.length > 0 || reviews.error || !meals.length) && <section aria-labelledby="profile-reviews" className="flex flex-col gap-3">
        <h2 id="profile-reviews" className="text-lg font-bold">{t("reviews")}</h2>
        {reviews.error && <p className="text-sm text-ink-soft">{t("loadError")}</p>}
        {!reviews.error && reviewPlaces.length === 0 && <p className="text-sm text-ink-soft">{t("emptyReviews")}</p>}
        {reviewPlaces.map(({ review, place, ranking }) => (
          <article key={review.id} className="rounded-[var(--radius-card)] border border-line bg-paper p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <Link href={`/r/${place.id}`} className="font-bold text-ink hover:underline">{place.name}</Link>
                <p className="text-xs text-ink-soft">
                  <time dateTime={review.visited_on}>{date.format(new Date(`${review.visited_on}T00:00:00Z`))}</time>
                </p>
              </div>
              {ranking && (
                <p className="shrink-0 text-sm font-bold text-tomato">
                  <span role="img" aria-label={tr(`bucket.${ranking.bucket}`)}>{BUCKET_EMOJI[ranking.bucket]}</span>
                  {mine && ranking.score_raw != null && ` ${formatScore(ranking.score_raw)}`}
                </p>
              )}
            </div>
            {review.verdict && <p className="mt-2 text-sm text-ink-soft">{tr(`verdictOptions.${review.verdict}`)}</p>}
            {review.comment && <p className="mt-2 whitespace-pre-line break-words text-sm leading-relaxed">{review.comment}</p>}
          </article>
        ))}
      </section>}
    </main>
  );
}
