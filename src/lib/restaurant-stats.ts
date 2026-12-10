/**
 * 餐厅详情页的汇总：把"你能看到的评价"汇总成
 *   - 档位分布（😋 好吃 / 😐 一般 / 😣 不行 各几条）
 *   - 菜品口碑（每道菜 👍 / 😐 / 👎 各几票，按口碑从好到差排）
 *   - 口味标签平均（辣度、咸淡……0–4）
 *   - 分项评分平均（口味、性价比、环境、服务，1–5）
 *   - 大家选的菜系（按被选次数）
 *
 * 这里只做计算、不读数据库，方便单独测试；数据由餐厅页查好、整理成下面的格式传进来。
 * 传进来的只有你有权看到的评价（数据库 RLS 已经过滤；盲评中时没有任何别人的评价）。
 */
import type { Bucket, Dimension, DishVerdict, TasteDim } from "./review";

/** 一条评价里汇总要用到的部分 */
export type StatsReview = {
  bucket: Bucket | null;
  dishes: { id: string; name: string; verdict: DishVerdict }[];
  taste: { dimension: TasteDim; value: number }[];
  dimensions: { dimension: Dimension; score: number }[];
  cuisines: { id: number; nameZh: string; nameEn: string }[];
};

export type DishSummary = { id: string; name: string; great: number; ok: number; bad: number; total: number };
/** Each rated dish contributes equally, regardless of how often it was ordered. */
export function dishAverage(dishes: DishSummary[]): number {
  const sum = dishes.reduce((n, dish) => n + (10 * dish.great + 5 * dish.ok) / dish.total, 0);
  return sum / dishes.length;
}
export type AverageSummary<K extends string> = { key: K; average: number; count: number };
export type CuisineSummary = { id: number; nameZh: string; nameEn: string; count: number };

export type RestaurantStats = {
  buckets: Record<Bucket, number>;
  dishes: DishSummary[];
  taste: AverageSummary<TasteDim>[];
  dimensions: AverageSummary<Dimension>[];
  cuisines: CuisineSummary[];
};

// 显示顺序固定（和写评价页一致）
const TASTE_ORDER: readonly TasteDim[] = ["spiciness", "saltiness", "sweetness", "oiliness", "portion"];
const DIMENSION_ORDER: readonly Dimension[] = ["taste", "value", "ambience", "service"];

type Sum = { sum: number; count: number };

export function summarizeReviews(reviews: StatsReview[]): RestaurantStats {
  const buckets: Record<Bucket, number> = { liked: 0, fine: 0, disliked: 0 };
  const dishes = new Map<string, DishSummary>();
  const taste = new Map<TasteDim, Sum>();
  const dimensions = new Map<Dimension, Sum>();
  const cuisines = new Map<number, CuisineSummary>();

  for (const review of reviews) {
    if (review.bucket) buckets[review.bucket]++;

    for (const dish of review.dishes) {
      const s = dishes.get(dish.id) ?? { id: dish.id, name: dish.name, great: 0, ok: 0, bad: 0, total: 0 };
      s[dish.verdict]++;
      s.total++;
      dishes.set(dish.id, s);
    }
    for (const tag of review.taste) addTo(taste, tag.dimension, tag.value);
    for (const dim of review.dimensions) addTo(dimensions, dim.dimension, dim.score);
    for (const cuisine of review.cuisines) {
      const s = cuisines.get(cuisine.id) ?? { ...cuisine, count: 0 };
      s.count++;
      cuisines.set(cuisine.id, s);
    }
  }

  return {
    buckets,
    dishes: [...dishes.values()].sort(compareDishes),
    taste: averages(TASTE_ORDER, taste),
    dimensions: averages(DIMENSION_ORDER, dimensions),
    cuisines: [...cuisines.values()].sort((a, b) => b.count - a.count || a.id - b.id),
  };
}

/**
 * 菜品口碑排序：👍 减 👎 越多越靠前；一样时 👍 多的在前，再一样时评价人数多的在前。
 */
function compareDishes(a: DishSummary, b: DishSummary): number {
  return b.great - b.bad - (a.great - a.bad) || b.great - a.great || b.total - a.total || a.name.localeCompare(b.name);
}

/** 一道菜大家的总体看法：推荐（👍 最多）/ 踩雷（👎 比 👍 多）/ 一般 */
export function dishTone(d: DishSummary): "great" | "bad" | "ok" {
  if (d.bad > d.great) return "bad";
  if (d.great > d.bad && d.great >= d.ok) return "great";
  return "ok";
}

/**
 * 口味平均值（0–4）落在哪一段：0–1.3 偏低端（如"不辣"），1.3–2.7 中间（如"中辣"），2.7–4 偏高端（如"特辣"）
 */
export function tasteLevel(average: number): "low" | "mid" | "high" {
  if (average < 4 / 3) return "low";
  if (average < 8 / 3) return "mid";
  return "high";
}

function addTo<K>(map: Map<K, Sum>, key: K, value: number) {
  if (!Number.isFinite(value)) return;
  const s = map.get(key) ?? { sum: 0, count: 0 };
  s.sum += value;
  s.count++;
  map.set(key, s);
}

/** 按固定顺序算平均（保留一位小数）；没人填的维度不出现 */
function averages<K extends string>(order: readonly K[], map: Map<K, Sum>): AverageSummary<K>[] {
  return order.flatMap((key) => {
    const s = map.get(key);
    return s && s.count > 0 ? [{ key, average: Math.round((s.sum / s.count) * 10) / 10, count: s.count }] : [];
  });
}
