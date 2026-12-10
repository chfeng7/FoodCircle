import type { MealReviewInput } from "./scoring-v1";

export const questionsV3 = [
  {"id":"satisfaction","weight":30,"prompt":{"zh":"这餐吃得满意吗？","en":"How satisfied were you?"},"options":[{"id":1,"points":10,"label":{"zh":"不满意","en":"Dissatisfied"}},{"id":2,"points":30,"label":{"zh":"一般","en":"Okay"}},{"id":3,"points":50,"label":{"zh":"满意","en":"Satisfied"}}]},
  {"id":"value","weight":15,"prompt":{"zh":"这餐花得值吗？","en":"Was this meal worth the price?"},"options":[{"id":1,"points":10,"label":{"zh":"不太值","en":"Poor value"}},{"id":2,"points":30,"label":{"zh":"还行","en":"Fair value"}},{"id":3,"points":50,"label":{"zh":"值得","en":"Good value"}}]},
  {"id":"revisit","weight":15,"prompt":{"zh":"下次还想来吗？","en":"Would you come back?"},"options":[{"id":1,"points":10,"label":{"zh":"不想来","en":"No"}},{"id":2,"points":30,"label":{"zh":"都可以","en":"Either way"}},{"id":3,"points":50,"label":{"zh":"还想来","en":"Yes"}}]}
] as const;
export type AnswersV3 = Record<(typeof questionsV3)[number]["id"], 1 | 2 | 3>;

export function completeAnswers(value: unknown): value is AnswersV3 {
  if (!value || typeof value !== "object" || Object.keys(value).length !== 3) return false;
  const answers = value as Record<string, unknown>;
  return questionsV3.every(q => q.options.some(option => option.id === answers[q.id]));
}

export const dimensionIdsV4 = ["flavor", "environment", "service", "cleanliness"] as const;

export function scoreMealV4(answers: AnswersV3, dimensions: MealReviewInput["dimensions"]) {
  let points = 0;
  for (const q of questionsV3) points += q.weight * q.options[answers[q.id] - 1].points;
  for (const id of dimensionIdsV4) {
    const stars = dimensions[id];
    if (!stars || !Number.isInteger(stars) || stars < 1 || stars > 5) return null;
    points += 100 * stars; // Each dimension contributes 10%, using integer tenths.
  }
  return Math.round(points / 100) / 10;
}
