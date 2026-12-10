/**
 * 餐厅详情页的几个区块（服务器组件）：
 *   ScoreSummary   分数概况：朋友均分、圈子分和城市排名、档位分布、必吃 / 踩雷 / 会再去
 *   DishSection    菜品口碑：每道菜 👍 😐 👎 各几票
 *   RatingSection  分项评分（口味 / 性价比 / 环境 / 服务）+ 口味标签（辣度、咸淡……）
 *
 * 除了圈子分，数据都只来自你能看到的评价。
 * 圈子分统计所有成员，但只给汇总分和人数，看不出是谁打的（见 docs/SCORING.md 4.2）。
 */
import { getTranslations } from "next-intl/server";
import { type DishSummary, dishAverage, dishTone, type RestaurantStats, tasteLevel } from "@/lib/restaurant-stats";
import { BUCKET_EMOJI, BUCKETS, type Bucket, formatScore } from "@/lib/review";
import type { RestaurantPin } from "@/lib/types";

/** 圈子榜里这家店的情况 */
export type CircleInfo = {
  score: number; // 圈子分（贝叶斯平均，0–10）
  rank: number; // 在这个城市（没有城市时是国家）排第几
  total: number; // 这个城市一共几家上榜
  reviewers: number; // 所有成员里几人评价过
  place: string; // 城市名或国家名
};

const card = "rounded-[var(--radius-card)] border border-line bg-paper";
const BUCKET_COLOR: Record<Bucket, string> = { liked: "bg-tomato", fine: "bg-saffron", disliked: "bg-charcoal" };

// ---------------------------------------------------------------------
// 分数概况
// ---------------------------------------------------------------------
export async function ScoreSummary({
  pin,
  stats,
  circle,
}: {
  pin: RestaurantPin | null;
  stats: RestaurantStats;
  circle: CircleInfo | null;
}) {
  const t = await getTranslations("restaurant");

  // 盲评中：别人的分数、评论、照片、名次全部看不到（数据库已经过滤，这里只是给个说明）
  if (pin?.is_blind && !pin.review_count) {
    return (
      <section className={`${card} flex gap-3 p-5`}>
        <span className="text-3xl" aria-hidden>
          🔒
        </span>
        <div>
          <p className="font-semibold">{t("blindTitle")}</p>
          <p className="mt-1 text-sm text-ink-soft">{t("blindBody")}</p>
        </div>
      </section>
    );
  }

  const reviewCount = pin?.review_count ?? 0;
  if (reviewCount === 0 && !circle) {
    return (
      <section className={`${card} p-5`}>
        <p className="text-ink-soft">{t("noReviews")}</p>
      </section>
    );
  }

  const chips = [
    pin && pin.must_eat_count > 0 ? t("mustEatCount", { count: pin.must_eat_count }) : null,
    pin && pin.avoid_count > 0 ? t("avoidCount", { count: pin.avoid_count }) : null,
    pin?.return_pct != null && reviewCount > 0 ? t("returnPct", { pct: pin.return_pct }) : null,
  ].filter((chip): chip is string => Boolean(chip));

  return (
    <section className={`${card} flex flex-col gap-4 p-5`}>
      <div className="flex items-end justify-between gap-4">
        {reviewCount > 0 ? (
          <div>
            <p className="text-xs font-semibold text-ink-soft">{t("averageScore")}</p>
            <p className="text-5xl leading-tight font-bold text-tomato">{formatScore(pin?.avg_score)}</p>
            <p className="text-sm text-ink-soft">{t("reviewCount", { count: reviewCount })}</p>
          </div>
        ) : (
          <p className="text-sm text-ink-soft">{t("noVisibleReviews")}</p>
        )}

        {circle ? (
          <div className="shrink-0 text-right">
            <p className="text-xs font-semibold text-ink-soft">{t("circleScore")}</p>
            <p className="text-3xl leading-tight font-bold">{circle.score.toFixed(1)}</p>
            <p className="text-xs text-ink-soft">
              {t("circleRank", { place: circle.place, rank: circle.rank, total: circle.total })}
            </p>
            <p className="text-xs text-ink-soft">{t("circleReviewers", { count: circle.reviewers })}</p>
          </div>
        ) : (
          <p className="max-w-[10rem] text-right text-xs text-ink-soft">{t("circleNotYet")}</p>
        )}
      </div>

      <BucketBar buckets={stats.buckets} />

      {chips.length > 0 && (
        <ul className="flex flex-wrap gap-2 text-sm">
          {chips.map((chip) => (
            <li key={chip} className="rounded-full bg-cream px-3 py-1">
              {chip}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 档位分布：一条三色的横条 + 下面的数字 */
async function BucketBar({ buckets }: { buckets: Record<Bucket, number> }) {
  const total = BUCKETS.reduce((sum, b) => sum + buckets[b], 0);
  if (total === 0) return null;
  const tr = await getTranslations("review");
  return (
    <div>
      <div className="flex h-2.5 overflow-hidden rounded-full bg-line">
        {BUCKETS.map((b) =>
          buckets[b] > 0 ? (
            <span key={b} className={BUCKET_COLOR[b]} style={{ width: `${(buckets[b] / total) * 100}%` }} />
          ) : null,
        )}
      </div>
      <div className="mt-1.5 flex gap-4 text-xs text-ink-soft">
        {BUCKETS.map((b) => (
          <span key={b}>
            {BUCKET_EMOJI[b]} {tr(`bucket.${b}`)} {buckets[b]}
          </span>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// 菜品口碑
// ---------------------------------------------------------------------
const DISHES_SHOWN = 6; // 先显示前几道，其余折叠

export async function DishSection({ dishes }: { dishes: DishSummary[] }) {
  if (dishes.length === 0) return null;
  const t = await getTranslations("restaurant");
  const labels = { great: t("dishRecommended"), bad: t("dishAvoid") };
  const rest = dishes.slice(DISHES_SHOWN);

  return (
    <section>
      <h2 className="mb-2 font-bold">{t("dishesTitle")}</h2>
      <p className="font-semibold">{t("dishScore", { score: dishAverage(dishes).toFixed(1) })}</p>
      <p className="mb-3 text-xs text-ink-soft">{t("dishOverview", { total: dishes.length, votes: dishes.reduce((n, d) => n + d.total, 0) })}</p>
      <DishRows dishes={dishes.slice(0, DISHES_SHOWN)} labels={labels} />
      {rest.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-sm font-semibold text-tomato">
            {t("showAllDishes", { count: dishes.length })}
          </summary>
          <div className="mt-2">
            <DishRows dishes={rest} labels={labels} />
          </div>
        </details>
      )}
    </section>
  );
}

function DishRows({ dishes, labels }: { dishes: DishSummary[]; labels: { great: string; bad: string } }) {
  return (
    <ul className={`${card} divide-y divide-line`}>
      {dishes.map((d) => {
        const tone = dishTone(d);
        const votes = [
          d.great > 0 ? `👍 ${d.great}` : null,
          d.ok > 0 ? `😐 ${d.ok}` : null,
          d.bad > 0 ? `👎 ${d.bad}` : null,
        ].filter(Boolean);
        return (
          <li key={d.id} className="flex items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate">{d.name}</span>
            {tone === "great" && (
              <span className="shrink-0 rounded-full bg-tomato/10 px-2 py-0.5 text-xs font-semibold text-tomato">
                {labels.great}
              </span>
            )}
            {tone === "bad" && (
              <span className="shrink-0 rounded-full bg-charcoal/10 px-2 py-0.5 text-xs font-semibold text-charcoal">
                {labels.bad}
              </span>
            )}
            <span className="shrink-0 text-sm whitespace-pre text-ink-soft tabular-nums">{votes.join("  ")}</span>
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------------
// 分项评分 + 口味标签
// ---------------------------------------------------------------------
export async function RatingSection({ stats }: { stats: RestaurantStats }) {
  if (stats.dimensions.length === 0 && stats.taste.length === 0) return null;
  const t = await getTranslations("restaurant");
  const tr = await getTranslations("review");

  return (
    <section className={`${card} flex flex-col gap-6 p-4`}>
      {stats.dimensions.length > 0 && (
        <div>
          <h2 className="mb-3 font-bold">{t("dimensionsTitle")}</h2>
          <ul className="grid grid-cols-2 gap-x-5 gap-y-3">
            {stats.dimensions.map((d) => (
              <li key={d.key}>
                <div className="flex items-baseline justify-between text-sm">
                  <span>{tr(`dimensionNames.${d.key}`)}</span>
                  <span className="font-bold tabular-nums">
                    {d.average.toFixed(1)}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-line">
                  <span className="block h-full rounded-full bg-tomato" style={{ width: `${(d.average / 5) * 100}%` }} />
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {stats.taste.length > 0 && (
        <div>
          <h2 className="mb-3 font-bold">{t("tasteTitle")}</h2>
          <ul className="flex flex-col gap-4">
            {stats.taste.map((x) => {
              const level = tasteLevel(x.average);
              const label =
                level === "low"
                  ? tr(`tasteLow.${x.key}`)
                  : level === "high"
                    ? tr(`tasteHigh.${x.key}`)
                    : t(`tasteMid.${x.key}`);
              return (
                <li key={x.key}>
                  <div className="flex items-baseline justify-between text-sm">
                    <span>
                      <span className="font-semibold">{tr(`tasteDims.${x.key}`)}</span>
                      <span className="ml-2">{label}</span>
                    </span>
                    <span className="text-xs text-ink-soft">{t("ratedBy", { count: x.count })}</span>
                  </div>
                  {/* 0–4 的刻度条，圆点 = 大家标记的平均位置 */}
                  <div className="relative mt-2 h-1.5 rounded-full bg-line">
                    <span
                      className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-tomato ring-2 ring-paper"
                      style={{ left: `${(x.average / 4) * 100}%` }}
                    />
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-ink-soft">
                    <span>{tr(`tasteLow.${x.key}`)}</span>
                    <span>{tr(`tasteHigh.${x.key}`)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
