"use client";

/**
 * 写评价的完整流程。前面几步都在浏览器里完成，最后一次性提交：
 *   1. 选档：😋 好吃 / 😐 一般 / 😣 不行
 *   2. 比较：和你吃过的同档店比几次（最多 5 次），排出这家在你心中的位置
 *   3. 快速标签：还会再来吗、必吃 / 踩雷 → 到这一步就可以发布
 *   4. 补充（都可以不填）：照片、评论、点了什么、菜品记录
 * 修改评价时直接从第 3 步开始；想重新排名就点"重新排名"。
 */
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import {
  answer,
  insertionIndex,
  isFinished,
  MAX_COMPARISONS,
  nextIndex,
  previewScore,
  type Search,
  startSearch,
} from "@/lib/ranking";
import {
  BUCKET_EMOJI,
  BUCKETS,
  type Bucket,
  type ComparisonInput,
  type Dimension,
  DIMENSIONS,
  DISH_VERDICT_EMOJI,
  DISH_VERDICTS,
  type DishInput,
  type DishVerdict,
  dishKey,
  formatScore,
  MAX_COMMENT,
  MAX_DISHES,
  normalizeDishName,
  type ReviewInput,
  TASTE_DIMS,
  type TasteDim,
  type Verdict,
  VERDICTS,
  WOULD_RETURN,
  type WouldReturn,
} from "@/lib/review";
import type { ReviewVisibility } from "@/lib/types";
import { deleteReview, saveReview } from "./actions";
import { type PickedPhoto, PhotoPicker } from "./PhotoPicker";
import { MenuScanner } from "./MenuScanner";
import type { MenuDish } from "@/lib/menu-recognition";
import type { DishTags } from "@/lib/review";

/** 你已经排名的一家店（用来比较） */
export type RankedItem = { reviewId: string; name: string; city: string | null; score: number | null };
/** 修改评价时带进来的旧内容 */
export type ExistingReview = {
  bucket: Bucket | null; // null = 排名丢失，需要重新排
  score: number | null;
  rank: number | null;
  wouldReturn: WouldReturn | null;
  verdict: Verdict | null;
  comment: string;
  visibility: ReviewVisibility;
  dimensions: Partial<Record<Dimension, number>>;
  tasteTags: Partial<Record<TasteDim, number>>;
  dishes: DishInput[];
  photos: PickedPhoto[];
};

type Props = {
  restaurant: { id: string; name: string; city: string | null };
  userId: string;
  reviewId: string;
  existing: ExistingReview | null;
  lists: Record<Bucket, RankedItem[]>; // 每一档里你已排名的店，最好 → 最差
  knownDishes: string[]; // 朋友们在这家店记录过的菜
  hasVisit: boolean;
  menuScanConfigured: boolean;
};

type Stage = "bucket" | "compare" | "details";
type DishRow = { key: string; name: string; verdict: DishVerdict | null } & DishTags;

export function ReviewFlow(props: Props) {
  const t = useTranslations("review");
  const { restaurant, existing, lists } = props;
  const [reviewId] = useState(props.reviewId); // 固定下来：照片上传路径要用

  // ------------------------------------------------------------------
  // 排名
  // ------------------------------------------------------------------
  const hasRanking = Boolean(existing?.bucket);
  const [stage, setStage] = useState<Stage>(hasRanking ? "details" : "bucket");
  const [bucket, setBucket] = useState<Bucket | null>(null); // 这次新选的档；null = 沿用原排名
  const [search, setSearch] = useState<Search>(startSearch(0));
  const [history, setHistory] = useState<Search[]>([]); // 用来"上一步"
  const [comparisons, setComparisons] = useState<ComparisonInput[]>([]);
  const [pos, setPos] = useState<number | null>(null); // 最终插入位置

  const list = bucket ? lists[bucket] : [];

  function chooseBucket(b: Bucket) {
    const s = startSearch(lists[b].length);
    setBucket(b);
    setSearch(s);
    setHistory([]);
    setComparisons([]);
    if (isFinished(s)) {
      // 这一档还没有别的店：不用比较
      setPos(insertionIndex(s));
      setStage("details");
    } else {
      setPos(null);
      setStage("compare");
    }
  }

  function choose(newIsBetter: boolean) {
    const other = list[nextIndex(search)];
    const next = answer(search, newIsBetter);
    setHistory((h) => [...h, search]);
    setComparisons((c) => [...c, { comparedReviewId: other.reviewId, result: newIsBetter ? "better" : "worse" }]);
    setSearch(next);
    if (isFinished(next)) {
      setPos(insertionIndex(next));
      setStage("details");
    }
  }

  function skip() {
    setPos(insertionIndex(search));
    setStage("details");
  }

  function undo() {
    if (history.length === 0) {
      setStage("bucket");
      return;
    }
    setSearch(history[history.length - 1]);
    setHistory((h) => h.slice(0, -1));
    setComparisons((c) => c.slice(0, -1));
  }

  function restartRanking() {
    setBucket(null);
    setPos(null);
    setStage("bucket");
  }

  function keepOldRanking() {
    setBucket(null);
    setPos(null);
    setStage("details");
  }

  // ------------------------------------------------------------------
  // 标签和补充信息
  // ------------------------------------------------------------------
  const [wouldReturn, setWouldReturn] = useState<WouldReturn | null>(existing?.wouldReturn ?? null);
  const [verdict, setVerdict] = useState<Verdict | null>(existing?.verdict ?? null);
  const [photos, setPhotos] = useState<PickedPhoto[]>(existing?.photos ?? []);
  const [uploading, setUploading] = useState(false);
  const [comment, setComment] = useState(existing?.comment ?? "");
  const [dimensions, setDimensions] = useState<Partial<Record<Dimension, number>>>(existing?.dimensions ?? {});
  const [taste, setTaste] = useState<Partial<Record<TasteDim, number>>>(existing?.tasteTags ?? {});
  const [dishes, setDishes] = useState<DishRow[]>(() => initialDishes(existing?.dishes ?? [], props.knownDishes));
  const [newDish, setNewDish] = useState("");

  const ratedDishes = dishes.filter((d) => d.verdict).length;

  function setDishVerdict(key: string, v: DishVerdict | null) {
    setDishes((rows) => rows.map((r) => (r.key === key ? { ...r, verdict: v } : r)));
  }

  function addDish() {
    const name = normalizeDishName(newDish);
    if (!name || ratedDishes >= MAX_DISHES) return;
    const key = dishKey(name);
    setDishes((rows) =>
      rows.some((r) => r.key === key) ? rows : [{ key, name, verdict: null }, ...rows],
    );
    setNewDish("");
  }

  function addScannedDishes(picks: MenuDish[]) {
    setDishes(rows => {
      const previous = new Map(rows.map(row => [row.key, row]));
      const scanned = picks.map(({ name, categoryId, cuisineId }) => {
        const key = dishKey(name);
        const old = previous.get(key);
        previous.delete(key);
        return { key, name, verdict: old?.verdict ?? null, categoryId: categoryId ?? old?.categoryId, cuisineId: cuisineId ?? old?.cuisineId };
      });
      return [...scanned, ...previous.values()];
    });
  }

  // ------------------------------------------------------------------
  // 发布 / 删除
  // ------------------------------------------------------------------
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    if (uploading) {
      setError("photosUploading");
      return;
    }
    const payload: ReviewInput = {
      restaurantId: restaurant.id,
      reviewId,
      ranking:
        bucket && pos != null
          ? {
              bucket,
              aboveReviewId: list[pos - 1]?.reviewId ?? null,
              belowReviewId: list[pos]?.reviewId ?? null,
              comparisons,
            }
          : null,
      wouldReturn,
      verdict,
      comment,
      dimensions,
      tasteTags: taste,
      dishes: dishes.flatMap(d => d.verdict ? [{ name: d.name, verdict: d.verdict, categoryId: d.categoryId, cuisineId: d.cuisineId }] : []),
      photos: photos.map((p) => ({ path: p.path, width: p.width, height: p.height })),
    };
    startTransition(async () => {
      const res = await saveReview(payload); // 成功时服务器会直接跳转到餐厅页
      if (res?.error) setError(res.error);
    });
  }

  function remove() {
    if (!window.confirm(t("deleteConfirm"))) return;
    setError(null);
    startTransition(async () => {
      const res = await deleteReview(restaurant.id);
      if (res?.error) setError("unknown");
    });
  }

  // ------------------------------------------------------------------
  // 页面
  // ------------------------------------------------------------------
  const backLink = (
    <Link href={`/r/${restaurant.id}`} className="text-sm font-semibold text-ink-soft">
      ← {restaurant.name}
    </Link>
  );

  if (stage === "bucket") {
    return (
      <div className="flex flex-col gap-6">
        {backLink}
        <h1 className="text-2xl font-bold">{t("bucketQuestion", { name: restaurant.name })}</h1>
        <div className="flex flex-col gap-3">
          {BUCKETS.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => chooseBucket(b)}
              className="flex items-center gap-4 rounded-[var(--radius-card)] border-2 border-line bg-paper p-5 text-left active:border-tomato"
            >
              <span className="text-4xl" aria-hidden>
                {BUCKET_EMOJI[b]}
              </span>
              <span>
                <span className="block text-lg font-bold">{t(`bucket.${b}`)}</span>
                <span className="block text-sm text-ink-soft">{t(`bucketHint.${b}`)}</span>
              </span>
            </button>
          ))}
        </div>
        {hasRanking && (
          <button type="button" onClick={keepOldRanking} className="text-sm font-semibold text-ink-soft underline">
            {t("keepRank")}
          </button>
        )}
        {!props.hasVisit && !existing && <p className="text-sm text-ink-soft">{t("noVisitHint")}</p>}
      </div>
    );
  }

  if (stage === "compare") {
    const other = list[nextIndex(search)];
    return (
      <div className="flex flex-col gap-6">
        {backLink}
        <div>
          <p className="text-sm text-ink-soft">
            {t("compareProgress", { n: search.asked + 1, max: MAX_COMPARISONS })}
          </p>
          <h1 className="mt-1 text-2xl font-bold">{t("compareQuestion")}</h1>
          <p className="mt-1 text-sm text-ink-soft">{t("compareHint")}</p>
        </div>
        <div className="flex flex-col gap-3">
          <CompareCard title={restaurant.name} subtitle={t("thisOne")} onClick={() => choose(true)} highlight />
          <p className="text-center text-sm font-bold text-ink-soft">VS</p>
          <CompareCard
            title={other.name}
            subtitle={[other.city, t("myScore", { score: formatScore(other.score) })].filter(Boolean).join(" · ")}
            onClick={() => choose(false)}
          />
        </div>
        <div className="flex items-center justify-between text-sm font-semibold text-ink-soft">
          <button type="button" onClick={undo}>
            ← {t("undo")}
          </button>
          <button type="button" onClick={skip} className="underline">
            {t("skip")}
          </button>
        </div>
      </div>
    );
  }

  // ---- 第 3、4 步：标签 + 补充 ----
  // 修改评价时，原来填过的那几项默认展开（只看旧内容，不随输入变化，免得删光文字时突然收起）
  return (
    <div className="flex flex-col gap-5">
      {backLink}
      <h1 className="text-2xl font-bold">{existing ? t("titleEdit") : t("titleNew")}</h1>

      {/* 排名结果 */}
      <section className="flex items-center justify-between gap-3 rounded-[var(--radius-card)] bg-paper p-4">
        {bucket && pos != null ? (
          <div>
            <p className="font-bold">
              {BUCKET_EMOJI[bucket]} {t(`bucket.${bucket}`)} ·{" "}
              {t("scorePreview", { score: formatScore(previewScore(bucket, pos, list.length)) })}
            </p>
            <p className="mt-0.5 text-sm text-ink-soft">
              {t("rankPreviewHint", { bucket: t(`bucket.${bucket}`), pos: pos + 1, total: list.length + 1 })}
            </p>
          </div>
        ) : existing?.bucket ? (
          <div>
            <p className="font-bold">
              {BUCKET_EMOJI[existing.bucket]} {t(`bucket.${existing.bucket}`)} ·{" "}
              {t("score", { score: formatScore(existing.score) })}
            </p>
            {existing.rank != null && (
              <p className="mt-0.5 text-sm text-ink-soft">{t("myRank", { rank: existing.rank })}</p>
            )}
          </div>
        ) : null}
        <button type="button" onClick={restartRanking} className="shrink-0 text-sm font-semibold text-tomato">
          {bucket ? t("compareAgain") : t("rerank")}
        </button>
      </section>

      <section className="rounded-card border border-line bg-paper p-4">
        <h2 className="font-bold">{t("personalTaste")}</h2>
        <p className="mt-1 mb-3 text-xs text-ink-soft">{t("personalTasteHint")}</p>
        <div className="space-y-2">
          {TASTE_DIMS.map(dim => {
            const old = existing?.tasteTags[dim];
            const levels = old === 1 || old === 3 ? [0, 2, 4, old].sort() : [0, 2, 4];
            return (
              <div key={dim} role="group" aria-label={t(`tasteDims.${dim}`)} className="flex flex-wrap items-center gap-1.5">
                <span className="min-w-10 text-sm">{t(`tasteDims.${dim}`)}</span>
                {levels.map(level => (
                  <Chip key={level} on={taste[dim] === level}
                    onClick={() => setTaste(prev => withValue(prev, dim, prev[dim] === level ? null : level))}>
                    {level === 0 ? t(`tasteLow.${dim}`) : level === 4 ? t(`tasteHigh.${dim}`) :
                      level === 2 ? t(`tasteMiddle.${dim}`) : t("previousLevel", { level: level + 1 })}
                  </Chip>
                ))}
              </div>
            );
          })}
        </div>
      </section>
      <section className="rounded-card border border-line bg-paper p-4">
        <h2 className="mb-2 font-bold">{t("dimensions")}</h2>
        {DIMENSIONS.map((dim) => (
          <div key={dim} role="group" aria-label={t(`dimensionNames.${dim}`)} className="flex items-center justify-between gap-3 py-1">
            <span className="text-sm font-semibold">{t(`dimensionNames.${dim}`)}</span>
            <Stars value={dimensions[dim] ?? null} onChange={(v) => setDimensions(prev => withValue(prev, dim, v))} />
          </div>
        ))}
      </section>
      {/* 快速标签 */}
      <section className="flex flex-col gap-4">
        <Group label={t("wouldReturn")}>
          <Choice
            value={wouldReturn}
            onChange={setWouldReturn}
            options={WOULD_RETURN.map((v) => ({ value: v, label: t(`wouldReturnOptions.${v}`) }))}
          />
        </Group>
        <Group label={t("verdict")}>
          <Choice
            value={verdict}
            onChange={setVerdict}
            options={VERDICTS.map((v) => ({ value: v, label: t(`verdictOptions.${v}`) }))}
          />
        </Group>
      </section>

      <Section title={`🍽️ ${t("dishes")}`} open={true}>
        <MenuScanner configured={props.menuScanConfigured} onAdd={addScannedDishes} />
        <p className="mb-3 text-xs text-ink-soft">{t("dishesHint")}</p>
        {dishes.length > 0 && (
          <ul className="mb-3 flex flex-col divide-y divide-line">
            {dishes.map((d) => (
              <li key={d.key} className="flex items-center gap-2 py-2">
                <span className={`min-w-0 flex-1 truncate ${d.verdict ? "font-semibold" : "text-ink-soft"}`}>
                  {d.name}
                </span>
                {DISH_VERDICTS.map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={d.verdict === v}
                    aria-label={t(`dishVerdict.${v}`)}
                    title={t(`dishVerdict.${v}`)}
                    disabled={!d.verdict && ratedDishes >= MAX_DISHES}
                    onClick={() => setDishVerdict(d.key, d.verdict === v ? null : v)}
                    className={`h-9 w-9 rounded-full border text-lg ${
                      d.verdict === v ? "border-tomato bg-tomato/10" : "border-line bg-paper opacity-60"
                    }`}
                  >
                    {DISH_VERDICT_EMOJI[v]}
                  </button>
                ))}
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <input
            value={newDish}
            onChange={(e) => setNewDish(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                addDish();
              }
            }}
            maxLength={80}
            placeholder={t("dishPlaceholder")}
            className="min-w-0 flex-1 rounded-2xl border border-line bg-paper px-4 py-2.5 text-base outline-none focus:border-tomato"
          />
          <button
            type="button"
            onClick={addDish}
            disabled={!newDish.trim() || ratedDishes >= MAX_DISHES}
            className="rounded-2xl bg-ink px-4 font-semibold text-cream disabled:opacity-40"
          >
            {t("addDish")}
          </button>
        </div>
      </Section>

      <Section title={`📷 ${t("photos")}`} open={!!existing?.photos.length}>
        <PhotoPicker
          userId={props.userId}
          reviewId={reviewId}
          photos={photos}
          setPhotos={setPhotos}
          onBusyChange={setUploading}
        />
      </Section>

      <Section title={`💬 ${t("comment")}`} open={!!existing?.comment}>
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={MAX_COMMENT}
          rows={4}
          placeholder={t("commentPlaceholder")}
          className="w-full rounded-2xl border border-line bg-paper px-4 py-3 text-base outline-none focus:border-tomato"
        />
        <p className="mt-1 text-right text-xs text-ink-soft">
          {comment.length} / {MAX_COMMENT}
        </p>
      </Section>

      {existing && (
        <button
          type="button"
          onClick={remove}
          disabled={pending}
          className="mt-4 self-center text-sm font-semibold text-charcoal underline disabled:opacity-50"
        >
          {t("delete")}
        </button>
      )}

      <p className="text-sm text-ink-soft">{t(existing && existing.visibility !== "all_members" ? "legacyAudience" : "memberAudience")}</p>

      {/* 发布按钮固定在屏幕底部，单手好按 */}
      <div className="fixed inset-x-0 bottom-0 z-20 mx-auto max-w-md border-t border-line bg-cream/95 px-4 pt-3 pb-safe backdrop-blur">
        {error && (
          <p role="alert" className="mb-2 text-center text-sm text-tomato">
            {t(`errors.${error}`)}
          </p>
        )}
        <button
          type="button"
          onClick={save}
          disabled={pending || uploading}
          className="w-full rounded-full bg-tomato py-4 text-lg font-semibold text-paper active:bg-tomato-dark disabled:opacity-60"
        >
          {pending ? t("saving") : uploading ? t("uploading") : existing ? t("saveEdit") : t("save")}
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------
// 小组件
// ---------------------------------------------------------------------

function CompareCard({
  title,
  subtitle,
  onClick,
  highlight = false,
}: {
  title: string;
  subtitle: string;
  onClick: () => void;
  highlight?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-[var(--radius-card)] border-2 p-6 text-left active:scale-[0.99] ${
        highlight ? "border-tomato bg-tomato/5" : "border-line bg-paper"
      }`}
    >
      <span className="block text-xl font-bold">{title}</span>
      <span className="mt-1 block text-sm text-ink-soft">{subtitle}</span>
    </button>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-semibold text-ink-soft">{label}</p>
      {children}
    </div>
  );
}

function Section({ title, open, children }: { title: string; open: boolean; children: React.ReactNode }) {
  return (
    <details className="rounded-[var(--radius-card)] border border-line bg-paper" open={open}>
      <summary className="cursor-pointer px-4 py-3 font-semibold">{title}</summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}

/** 单选按钮组：再点一次已选中的 = 取消 */
function Choice<T extends string | number>({
  value,
  onChange,
  options,
}: {
  value: T | null;
  onChange: (v: T | null) => void;
  options: { value: T; label: string }[];
}) {
  return (
    <div className="flex gap-2">
      {options.map((o) => {
        const on = value === o.value;
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(on ? null : o.value)}
            className={`flex-1 rounded-2xl border px-2 py-3 text-sm ${
              on ? "border-tomato bg-tomato/10 font-semibold text-tomato" : "border-line bg-paper"
            }`}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-sm ${
        on ? "border-tomato bg-tomato/10 font-semibold text-tomato" : "border-line bg-paper"
      }`}
    >
      {children}
    </button>
  );
}

/** 1–5 星（分项打分）：再点一次当前星数 = 不填 */
function Stars({ value, onChange }: { value: number | null; onChange: (v: number | null) => void }) {
  const t = useTranslations("review");
  return (
    <div className="flex gap-1">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={t("starLabel", { count: n })}
          aria-pressed={value === n}
          onClick={() => onChange(value === n ? null : n)}
          className={`min-h-9 min-w-7 text-2xl leading-none ${value != null && n <= value ? "text-saffron" : "text-line"}`}
        >
          ★
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------
// 工具函数
// ---------------------------------------------------------------------

/** 菜的列表：你评价过的菜 + 朋友们在这家店记录过的菜（还没评价） */
function initialDishes(mine: DishInput[], known: string[]): DishRow[] {
  const rows: DishRow[] = mine.map((d) => ({ key: dishKey(d.name), name: d.name, verdict: d.verdict }));
  const seen = new Set(rows.map((r) => r.key));
  for (const name of known) {
    const key = dishKey(name);
    if (!seen.has(key)) {
      seen.add(key);
      rows.push({ key, name, verdict: null });
    }
  }
  return rows;
}

function withValue<K extends string>(obj: Partial<Record<K, number>>, key: K, value: number | null) {
  const next = { ...obj };
  if (value == null) delete next[key];
  else next[key] = value;
  return next;
}
