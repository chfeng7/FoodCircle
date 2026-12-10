/**
 * 个人排名：二分插入（在浏览器里一步步问用户"哪家更好"）。
 *
 * 同一档里你已经评价过的店，按"最好 → 最差"排成一列（list）。
 * 新店每次和剩余范围中间的那家比：更好 → 去前半段，更差 → 去后半段。
 * 最多比 MAX_COMPARISONS 次：31 家以内能找到精确位置；更多时取剩余范围的中间（近似位置）。
 *
 * 最终位置 pos（0 = 排最前）表示新店插在 list[pos] 前面：
 *   above = list[pos - 1]：比新店好、最接近的那家
 *   below = list[pos]    ：比新店差、最接近的那家
 * 这两个 id 交给数据库函数 place_in_ranking()，由它算出分数。
 */
import { BUCKET_RANGE, type Bucket } from "@/lib/review";

export const MAX_COMPARISONS = 5;

/** 搜索状态：新店的位置一定在 [lo, hi] 之间；asked = 已经比了几次 */
export type Search = { lo: number; hi: number; asked: number };

export function startSearch(count: number): Search {
  return { lo: 0, hi: count, asked: 0 };
}

export function isFinished(s: Search) {
  return s.lo >= s.hi || s.asked >= MAX_COMPARISONS;
}

/** 下一次要比较的那家在 list 里的下标 */
export function nextIndex(s: Search) {
  return Math.floor((s.lo + s.hi) / 2);
}

/** 记录一次回答：newIsBetter = 新店比 list[nextIndex] 更好 */
export function answer(s: Search, newIsBetter: boolean): Search {
  const mid = nextIndex(s);
  return newIsBetter
    ? { lo: s.lo, hi: mid, asked: s.asked + 1 }
    : { lo: mid + 1, hi: s.hi, asked: s.asked + 1 };
}

/** 最终插入位置：比完了就是精确位置；提前结束（跳过或到了次数上限）取剩余范围的中间 */
export function insertionIndex(s: Search) {
  return s.lo >= s.hi ? s.lo : nextIndex(s);
}

/**
 * 预估分数，算法和数据库 recompute_user_scores() 相同：
 * 插入后这一档共 k 家，新店排第 i 名（1 = 最好）→ 下限 + (上限 − 下限) × (k − i + 1) / (k + 1)
 */
export function previewScore(bucket: Bucket, pos: number, countBefore: number) {
  const [lo, hi] = BUCKET_RANGE[bucket];
  const k = countBefore + 1;
  const i = pos + 1;
  return lo + ((hi - lo) * (k - i + 1)) / (k + 1);
}
