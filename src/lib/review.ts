/**
 * 评价相关的常量、类型和小工具（浏览器和服务器共用）。
 * 取值范围和数据库约束一致，见 supabase/migrations/20261128000000_init_schema.sql。
 */
import type { ReviewVisibility } from "@/lib/types";

// 档位：先选好吃 / 一般 / 不行，再在档内和自己吃过的店比较
export const BUCKETS = ["liked", "fine", "disliked"] as const;
export type Bucket = (typeof BUCKETS)[number];
export const BUCKET_EMOJI: Record<Bucket, string> = { liked: "😋", fine: "😐", disliked: "😣" };
/** 每档对应的分数区间（和数据库函数 recompute_user_scores() 一致） */
export const BUCKET_RANGE: Record<Bucket, [number, number]> = {
  liked: [6.5, 10],
  fine: [3.5, 6.5],
  disliked: [0, 3.5],
};

export const WOULD_RETURN = ["definitely", "maybe", "never"] as const;
export type WouldReturn = (typeof WOULD_RETURN)[number];

export const VERDICTS = ["must_eat", "avoid"] as const; // 🔥必吃 / 💣踩雷
export type Verdict = (typeof VERDICTS)[number];

export const DISH_VERDICTS = ["great", "ok", "bad"] as const;
export type DishVerdict = (typeof DISH_VERDICTS)[number];
export const DISH_VERDICT_EMOJI: Record<DishVerdict, string> = { great: "👍", ok: "😐", bad: "👎" };

/** 分项打分（1–5，可选） */
export const DIMENSIONS = ["taste", "value", "ambience", "service"] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/** 口味标签（0–4，可选）：描述这家店的客观特征，以后用来分析每个人的口味 */
export const TASTE_DIMS = ["spiciness", "saltiness", "sweetness", "oiliness", "portion"] as const;
export type TasteDim = (typeof TASTE_DIMS)[number];

export const VISIBILITIES = ["friends", "friends_of_friends", "all_members"] as const satisfies readonly ReviewVisibility[];

export const MAX_PHOTOS = 6;
export const MAX_DISHES = 20;
export const MAX_COMMENT = 2000;
export const MAX_TAGS = 10; // 菜系、食物类别各最多选几个
export const PHOTO_BUCKET = "review-photos";

export type ReviewPhotoInput = { path: string; width: number | null; height: number | null };
export type DishTags = { categoryId?: number; cuisineId?: number };
export type DishInput = { name: string; verdict: DishVerdict } & DishTags;
/** 一次比较：新店相对被比较的店是更好（better）还是更差（worse） */
export type ComparisonInput = { comparedReviewId: string; result: "better" | "worse" };

export type RankingInput = {
  bucket: Bucket;
  aboveReviewId: string | null; // 比新店好、最接近的那家（没有 = 新店排第一）
  belowReviewId: string | null; // 比新店差、最接近的那家（没有 = 新店排最后）
  comparisons: ComparisonInput[];
};

/** 浏览器提交给服务器的整条评价 */
export type ReviewInput = {
  restaurantId: string;
  /** 新评价：页面预先生成的 id（照片上传路径要用）；修改：原评价的 id */
  reviewId: string;
  /** 个人排名；null = 修改评价时保留原来的排名 */
  ranking: RankingInput | null;
  wouldReturn: WouldReturn | null;
  verdict: Verdict | null;
  comment: string;
  dimensions: Partial<Record<Dimension, number>>;
  tasteTags: Partial<Record<TasteDim, number>>;
  dishes: DishInput[];
  photos: ReviewPhotoInput[];
};

/** 菜名统一格式：合并多余空格（数据库按"忽略大小写和多余空格"去重） */
export function normalizeDishName(name: string) {
  return name.replace(/\s+/g, " ").trim().slice(0, 80);
}

/** 和数据库 dishes.name_key 的算法一致：用来判断是不是同一道菜 */
export function dishKey(name: string) {
  return normalizeDishName(name).toLowerCase();
}

/** 价位显示：1 → "$" … 4 → "$$$$" */
export function priceLabel(tier: number | null | undefined) {
  return tier ? "$".repeat(tier) : "";
}

/** 分数显示：保留 1 位小数；没有分数显示 – */
export function formatScore(score: number | string | null | undefined) {
  if (score == null) return "–";
  const n = Number(score);
  return Number.isFinite(n) ? n.toFixed(1) : "–";
}

/** Supabase 嵌套查询一对一关系时，有时返回对象、有时返回数组：统一取第一个 */
export function one<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}
