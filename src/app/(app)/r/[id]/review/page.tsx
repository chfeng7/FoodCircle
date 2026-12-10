import Link from "next/link";
import { notFound } from "next/navigation";
import { getLocale, getTranslations } from "next-intl/server";
import { requireMember } from "@/lib/auth";
import type { SharedMenuItem, TasteKind } from "@/lib/scoring-v1";
import { createClient } from "@/lib/supabase/server";
import { MealReviewFlow, type MealSnapshot } from "./MealReviewFlow";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type MenuRow = { id: string; raw_name: string; category_id: number | null; cuisine_id: number | null; taste_kind: TasteKind | null };
type Tag = { id: number; name_en: string; name_zh: string };

export default async function ReviewPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ visit?: string | string[] }>;
}) {
  const [{ id }, { visit: requestedVisit }] = await Promise.all([params, searchParams]);
  const restaurantId = id.toLowerCase();
  if (!UUID.test(restaurantId) || (requestedVisit && requestedVisit !== "new" &&
      (typeof requestedVisit !== "string" || !UUID.test(requestedVisit)))) notFound();

  const [{ user }, locale, t, supabase] = await Promise.all([
    requireMember(), getLocale(), getTranslations("mealReview"), createClient(),
  ]);
  const visitQuery = supabase.from("visits").select("id,visited_on").eq("restaurant_id", restaurantId);
  const [restaurant, visit, categories, cuisines] = await Promise.all([
    supabase.from("restaurants").select("id,name").eq("id", restaurantId).maybeSingle(),
    requestedVisit === "new" ? { data: null, error: null } : typeof requestedVisit === "string"
      ? visitQuery.eq("id", requestedVisit).maybeSingle()
      : visitQuery.order("visited_on", { ascending: false }).order("created_at", { ascending: false })
        .order("id", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("food_categories").select("id,name_en,name_zh"),
    supabase.from("cuisines").select("id,name_en,name_zh"),
  ]);
  if (restaurant.error) throw new Error("Could not load restaurant");
  if (!restaurant.data) notFound();
  if (visit.error) throw new Error("Could not load meal", { cause: visit.error });
  if (requestedVisit && requestedVisit !== "new" && !visit.data) notFound();
  const chosen = visit.data ? { id: visit.data.id, date: visit.data.visited_on } : null;

  let published: MealSnapshot | null = null;
  let sharedItems: SharedMenuItem[] = [];
  let canSave = true;
  let menuLoaded = true;
  if (chosen) {
    const [review, items] = await Promise.all([
      supabase.from("meal_reviews").select("score,scoring_version,answers,questionnaire_snapshot,dimension_stars,context,comment,dishTastes:meal_dish_feedback(itemId:visit_item_id::text,kind,fit,intensity),dishScores:meal_dish_scores(itemId:visit_item_id::text,stars),hearts:meal_review_dish_hearts(itemId:visit_item_id::text)")
        .eq("visit_id", chosen.id).eq("user_id", user.id).maybeSingle(),
      supabase.from("visit_items").select("id::text,raw_name,category_id,cuisine_id,taste_kind").eq("visit_id", chosen.id).order("id"),
    ]);
    published = review.data as MealSnapshot | null;
    if (review.error) canSave = false;
    menuLoaded = !items.error;
    sharedItems = ((items.data ?? []) as MenuRow[]).map(row => ({
      id: String(row.id), name: row.raw_name, categoryId: row.category_id, cuisineId: row.cuisine_id, tasteKind: row.taste_kind,
    }));
  } else {
    const { error } = await supabase.from("meal_reviews").select("id").limit(0);
    canSave = !error;
  }
  const names = (rows: Tag[] | null) => Object.fromEntries((rows ?? []).map(row => [row.id, locale === "zh" ? row.name_zh : row.name_en]));

  return (
    <main className="flex flex-col gap-4 pt-4 pb-12">
      <Link href={`/r/${restaurantId}`} className="self-start text-sm font-medium text-ink-soft hover:underline">
        <span aria-hidden="true">‹ </span>{t("back")}
      </Link>
      <header>
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <p className="wrap-break-word text-ink-soft">{restaurant.data.name}</p>
      </header>
      <MealReviewFlow
        key={chosen?.id ?? "new"}
        restaurantId={restaurantId}
        userId={user.id}
        draftVisitId={crypto.randomUUID()}
        reviewId={crypto.randomUUID()}
        visit={chosen}
        published={published}
        sharedItems={sharedItems}
        categories={names(categories.data)}
        cuisines={names(cuisines.data)}
        canSave={canSave}
        menuLoaded={menuLoaded}
        scannerConfigured={Boolean(process.env.DEEPSEEK_API_KEY?.trim())}
      />
    </main>
  );
}
