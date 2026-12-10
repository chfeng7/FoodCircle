import type { Locale } from "../i18n/config";
import type { AnswersV3 } from "./scoring-v3";
import type { DishTags, ReviewPhotoInput } from "./review";

type Text = Record<Locale, string>;
export type MealQuestion = "taste" | "value" | "revisit";
export type MealChoice = 1 | 2 | 3 | 4;
export type MealAnswers = Record<MealQuestion, MealChoice>;
export type MealContext = "everyday" | "friends_family" | "work" | "celebration";

type Choice = { id: MealChoice; points: number; label: Text };
type ScoredQuestion = { id: MealQuestion; weight: number; prompt: Text; options: Choice[] };
type ContextQuestion = { prompt: Text; options: { id: MealContext; label: Text }[] };

/** Locked V1 wording and weights, also written to every publication by the database. */
export const QUESTIONNAIRE_V1: { version: "V1"; questions: ScoredQuestion[]; context: ContextQuestion } = {
  version: "V1",
  questions: [
    {
      id: "taste",
      weight: 50,
      prompt: { zh: "这顿饭整体味道怎么样？", en: "How did the food taste overall?" },
      options: [
        { id: 1, points: 10, label: { zh: "不好吃，明显没达到预期", en: "Disappointing, well below expectations" } },
        { id: 2, points: 23, label: { zh: "尚可，但多数菜味道一般", en: "Passable, but most dishes were ordinary" } },
        { id: 3, points: 37, label: { zh: "好吃，多数菜都让我满意", en: "Good, I enjoyed most dishes" } },
        { id: 4, points: 50, label: { zh: "非常好吃，有让我记住的味道", en: "Excellent, the flavors stood out" } },
      ],
    },
    {
      id: "value",
      weight: 25,
      prompt: { zh: "以这次的花费来看，你觉得值吗？", en: "How was the value for what you spent?" },
      options: [
        { id: 1, points: 10, label: { zh: "不值，这个价格明显偏高", en: "Poor value, clearly overpriced" } },
        { id: 2, points: 23, label: { zh: "略贵，以这次体验来说不太划算", en: "A little expensive for the experience" } },
        { id: 3, points: 37, label: { zh: "价格合理，和体验相符", en: "Fairly priced for the experience" } },
        { id: 4, points: 50, label: { zh: "很划算，体验超过了这个价位的预期", en: "Great value, exceeded expectations for the price" } },
      ],
    },
    {
      id: "revisit",
      weight: 25,
      prompt: { zh: "如果以后遇到类似的场合，你还会选这家吗？", en: "Would you choose this place again for a similar occasion?" },
      options: [
        { id: 1, points: 10, label: { zh: "不会，想换另一家", en: "No, I would choose somewhere else" } },
        { id: 2, points: 23, label: { zh: "只有方便时才会考虑", en: "Only if it were convenient" } },
        { id: 3, points: 37, label: { zh: "愿意再来，也会考虑其他选择", en: "I would return, while still considering alternatives" } },
        { id: 4, points: 50, label: { zh: "会优先选这家", en: "It would be one of my first choices" } },
      ],
    },
  ],
  context: {
    prompt: { zh: "这顿饭主要是什么场合？", en: "What was the occasion for this meal?" },
    options: [
      { id: "everyday", label: { zh: "日常用餐", en: "Everyday meal" } },
      { id: "friends_family", label: { zh: "亲友聚餐", en: "Meal with friends or family" } },
      { id: "work", label: { zh: "工作或商务", en: "Work or business" } },
      { id: "celebration", label: { zh: "庆祝或特殊场合", en: "Celebration or special occasion" } },
    ],
  },
};

export function isMealAnswers(value: unknown): value is MealAnswers {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const answers = value as Record<string, unknown>;
  return Object.keys(answers).length === QUESTIONNAIRE_V1.questions.length &&
    QUESTIONNAIRE_V1.questions.every(q => q.options.some(option => option.id === answers[q.id]));
}

export function isMealContext(value: unknown): value is MealContext {
  return QUESTIONNAIRE_V1.context.options.some(option => option.id === value);
}

/** Integer tenths avoid accumulating floating-point errors before rounding once. */
export function scoreMealV1(answers: MealAnswers) {
  const points = QUESTIONNAIRE_V1.questions.reduce((sum, q) =>
    sum + q.options[answers[q.id] - 1].points * q.weight, 0);
  return Math.round(points / 100) / 10;
}

export type MealTarget = { restaurantId: string } & (
  { visitId: string; newVisitId: null; visitedOn: null } |
  { visitId: null; newVisitId: string; visitedOn: string }
);

export type TasteKind = "sweet" | "spicy" | "seasoning";
export type DishTaste = { itemId: string; kind: TasteKind; fit: number | null; intensity: number | null };
export type MenuCandidate = { name: string; source: "manual" | "menu_scan"; tasteKind?: TasteKind } & DishTags;
export type SharedMenuItem = { id: string; name: string; categoryId: number | null; cuisineId: number | null; tasteKind: TasteKind | null };

export type MealReviewInput = {
  dimensions: Partial<Record<"flavor" | "environment" | "service" | "cleanliness", number>>;
  target: MealTarget;
  reviewId: string;
  answers: AnswersV3;
  dishTastes: DishTaste[];
  dishScores: Record<string, number>;
  comment: string;
  heartIds: string[];
  photos: ReviewPhotoInput[];
};

export type SavedMealReview = { id: string; visit_id: string; score: number; scoring_version: string };
