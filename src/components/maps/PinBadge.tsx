/**
 * 地图图钉的样子（也用在列表里）：
 *   🔒 深色   = 你去过但还没评价（盲评中，别人的分数隐藏）
 *   灰色 ·    = 还没有你能看到的评价
 *   有分数    = 颜色按分数：≥8 深红，≥6.5 番茄红，≥3.5 黄色，<3.5 灰黑
 *   右上角小标 = 🔥 必吃多于踩雷 / 💣 踩雷多于必吃
 */
import type { RestaurantPin } from "@/lib/types";

export function pinColorClass(pin: RestaurantPin): string {
  if (pin.meal_stars == null && pin.is_blind && !pin.review_count) return "bg-ink";
  if (pin.meal_stars == null && pin.avg_score == null) return "bg-ink-soft/60";
  const s = pin.meal_stars != null ? 2 * pin.meal_stars : Number(pin.avg_score);
  if (s >= 8) return "bg-tomato-dark";
  if (s >= 6.5) return "bg-tomato";
  if (s >= 3.5) return "bg-saffron";
  return "bg-charcoal";
}

export function pinLabel(pin: RestaurantPin): string {
  if (pin.meal_stars != null) return `★${Number(pin.meal_stars).toFixed(1)}`;
  if (pin.is_blind && !pin.review_count) return "🔒";
  if (pin.avg_score == null) return "·";
  return Number(pin.avg_score).toFixed(1);
}

export function pinBadge(pin: RestaurantPin): string | null {
  if (pin.is_blind && !pin.review_count) return null;
  if (pin.must_eat_count > pin.avoid_count) return "🔥";
  if (pin.avoid_count > pin.must_eat_count) return "💣";
  return null;
}

const BASE_CLASS =
  "relative inline-flex h-9 min-w-9 items-center justify-center rounded-full border-2 px-1.5 text-sm font-bold text-paper shadow-md transition-transform";
const BADGE_CLASS = "absolute -top-2 -right-2 text-base leading-none";

function badgeClass(pin: RestaurantPin, selected: boolean) {
  return `${BASE_CLASS} ${pinColorClass(pin)} ${selected ? "scale-125 border-ink" : "border-paper"}`;
}

export function PinBadge({ pin, selected = false }: { pin: RestaurantPin; selected?: boolean }) {
  const badge = pinBadge(pin);
  return (
    <span className={badgeClass(pin, selected)}>
      {pinLabel(pin)}
      {badge && <span className={BADGE_CLASS}>{badge}</span>}
    </span>
  );
}

/** 同样的图钉，生成 HTML 文字（高德地图的标记只接受 HTML，不能直接放 React 组件） */
export function pinHtml(pin: RestaurantPin, selected = false): string {
  const badge = pinBadge(pin);
  // 标签只可能是数字、"·" 或 🔒，没有用户输入，可以直接拼接
  return `<span class="${badgeClass(pin, selected)}">${pinLabel(pin)}${
    badge ? `<span class="${BADGE_CLASS}">${badge}</span>` : ""
  }</span>`;
}
