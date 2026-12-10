"use server";

import { revalidatePath } from "next/cache";
import { getCurrentProfile } from "@/lib/auth";
import { MAX_COMMENT, MAX_PHOTOS, normalizeDishName, one, PHOTO_BUCKET } from "@/lib/review";
import {
  type MealReviewInput,
  type MealTarget,
  type MenuCandidate,
  type SavedMealReview,
  type SharedMenuItem,
} from "@/lib/scoring-v1";
import { createClient } from "@/lib/supabase/server";
import { completeAnswers } from "@/lib/scoring-v3";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHOTO_FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.webp$/;
const DB_ID = /^[1-9][0-9]{0,18}$/;
const MAX_ITEMS = 40;

type MealError = { error: "invalid" | "member" | "unavailable" | "unknown" };
type MenuResult = MealError | { visitId: string; items: SharedMenuItem[] };
type PublishResult = MealError | { review: SavedMealReview };

export async function saveMealMenu(target: MealTarget, candidates: MenuCandidate[]): Promise<MenuResult> {
  if (!validTarget(target) || !Array.isArray(candidates) || !candidates.length || candidates.length > MAX_ITEMS) {
    return { error: "invalid" };
  }
  const items: MenuCandidate[] = [];
  for (const item of candidates) {
    const name = typeof item?.name === "string" ? normalizeDishName(item.name) : "";
    if (!name || (item.source !== "manual" && item.source !== "menu_scan") ||
        !validTag(item.categoryId) || !validTag(item.cuisineId)) return { error: "invalid" };
    const tasteKind = item.source === "menu_scan" && (item.tasteKind === "sweet" || item.tasteKind === "spicy") ? item.tasteKind : undefined;
    items.push({ name, source: item.source, categoryId: item.categoryId, cuisineId: item.cuisineId, tasteKind });
  }
  if (!(await getCurrentProfile())) return { error: "member" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_meal_menu", { ...targetArgs(target), p_items: items });
  if (error) return actionError("saveMealMenu", error);
  const result = one(data as { visit_id: string; items: SharedMenuItem[] }[] | null);
  if (!result) return { error: "unknown" };
  // Return the confirmed menu to the open form. Refreshing the route here
  // would remount a newly created meal and discard answers already entered.
  return { visitId: result.visit_id, items: result.items };
}

export async function publishMealReview(input: MealReviewInput): Promise<PublishResult> {
  if (!input || !validTarget(input.target) || !validUuid(input.reviewId) || !completeAnswers(input.answers) ||
      !Array.isArray(input.dishTastes) || input.dishTastes.length > 160 ||
      typeof input.comment !== "string" || input.comment.length > MAX_COMMENT ||
      !Array.isArray(input.heartIds) || input.heartIds.length > MAX_ITEMS ||
      !input.heartIds.every(id => typeof id === "string" && DB_ID.test(id) && BigInt(id) <= 9_223_372_036_854_775_807n) ||
      !Array.isArray(input.photos) || input.photos.length > MAX_PHOTOS) {
    return { error: "invalid" };
  }

  const profile = await getCurrentProfile();
  if (!profile) return { error: "member" };
  const photoPrefix = `meals/${input.reviewId.toLowerCase()}/`;
  if (!input.photos.every(photo => typeof photo?.path === "string" && photo.path.startsWith(photoPrefix) &&
      PHOTO_FILE.test(photo.path.slice(photoPrefix.length)) && validDimension(photo.width) && validDimension(photo.height)) ||
      new Set(input.photos.map(p => p.path)).size !== input.photos.length) return { error: "invalid" };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_meal_v4", {
    ...targetArgs(input.target),
    p_review_id: input.reviewId,
    p_answers: input.answers,
    p_tastes: input.dishTastes,
    p_dish_scores: input.dishScores,
    p_dimensions: input.dimensions,
    p_comment: input.comment.trim(),
    p_heart_ids: [...new Set(input.heartIds)],
    p_photos: input.photos.map(({ path, width, height }) => ({ path, width, height })),
  });
  if (error) return actionError("publishMealReview", error);
  const saved = one(data as SavedMealReview[] | null);
  if (!saved) return { error: "unknown" };
  if (saved.id !== input.reviewId.toLowerCase() && input.photos.length) {
    // This form lost a race to another publication of the same meal.
    const removed = await supabase.storage.from(PHOTO_BUCKET).remove(input.photos.map(photo => photo.path));
    if (removed.error) console.error("[publishMealReview] duplicate photo cleanup");
  }

  revalidatePath(`/r/${input.target.restaurantId}`);
  revalidatePath(`/r/${input.target.restaurantId}/review`);
  revalidatePath(`/u/${profile.id}`);
  revalidatePath("/wishlist");
  revalidatePath("/");
  return { review: saved };
}

export async function removeSharedDish(restaurantId: string, visitId: string, itemId: string) {
  if (!validUuid(restaurantId) || !validUuid(visitId) || !DB_ID.test(itemId)) return "deleteFailed";
  const db = await createClient();
  const { data, error } = await db.rpc("remove_shared_dish", {
    p_restaurant_id: restaurantId, p_visit_id: visitId, p_item_id: itemId,
  });
  if (!error && data === "removed") return "removed";
  return data === "reviewed" ? "alreadyReviewed" : "deleteFailed";
}

function validTarget(target: unknown): target is MealTarget {
  if (!target || typeof target !== "object") return false;
  const { restaurantId, visitId, newVisitId, visitedOn } = target as Record<string, unknown>;
  if (!validUuid(restaurantId)) return false;
  if (validUuid(visitId)) return newVisitId === null && visitedOn === null;
  if (visitId !== null || !validUuid(newVisitId) || typeof visitedOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(visitedOn)) return false;
  const date = new Date(`${visitedOn}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === visitedOn;
}

function targetArgs(target: MealTarget) {
  return {
    p_restaurant_id: target.restaurantId,
    p_visit_id: target.visitId,
    p_new_visit_id: target.newVisitId,
    p_visited_on: target.visitedOn,
  };
}

function validUuid(id: unknown) {
  return typeof id === "string" && UUID.test(id);
}

function validTag(value: unknown) {
  return value === undefined || (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 32767);
}

function validDimension(value: unknown) {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 99999);
}

function actionError(action: string, error: { code: string; message: string }): MealError {
  if (error.code === "PGRST202" || error.code === "PGRST205" || error.code === "42883" || error.code === "42P01") {
    return { error: "unavailable" };
  }
  if (error.code === "42501") return { error: "member" };
  if (error.code === "22023" || error.code === "22P02" || error.code === "23503") return { error: "invalid" };
  console.error(`[${action}]`, error.code);
  return { error: "unknown" };
}
