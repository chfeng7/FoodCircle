import { QUESTIONNAIRE_V1, type MealAnswers, type MealReviewInput } from "./scoring-v1";

export const dimensionWeights = { flavor: 10, environment: 15, service: 15 } as const;
export const dimensionIds = Object.keys(dimensionWeights) as (keyof typeof dimensionWeights)[];

export function scoreMealV2(answers: MealAnswers, dimensions: MealReviewInput["dimensions"]) {
  let points = 0;
  for (const id of dimensionIds) {
    const stars = dimensions[id];
    if (!stars || !Number.isInteger(stars) || stars < 1 || stars > 5) return null;
    points += stars * 10 * dimensionWeights[id];
  }
  for (const q of QUESTIONNAIRE_V1.questions) {
    points += q.options[answers[q.id] - 1].points * (q.weight * 60 / 100);
  }
  return Math.round(points / 100) / 10;
}
