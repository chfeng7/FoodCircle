"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { inputClass } from "@/components/form";
import { dishKey, MAX_COMMENT, normalizeDishName } from "@/lib/review";
import {
  type MealReviewInput,
  type DishTaste,
  type MealTarget,
  type MenuCandidate,
  type SharedMenuItem,
} from "@/lib/scoring-v1";
import { publishMealReview, removeSharedDish, saveMealMenu } from "./meal-actions";
import { MenuScanner } from "./MenuScanner";
import { completeAnswers, questionsV3, dimensionIdsV4, scoreMealV4, type AnswersV3 } from "@/lib/scoring-v3";
import { SwipeDishRow } from "./SwipeDishRow";
import { DishTasteOptions } from "./DishTasteOptions";
import { PhotoPicker, type PickedPhoto } from "./PhotoPicker";

type SnapshotQuestion = {
  id: string;
  prompt: Record<"zh" | "en", string>;
  options: { id: string | number; label: Record<"zh" | "en", string> }[];
};
export type MealSnapshot = {
  score: number;
  scoring_version: string;
  answers: unknown;
  questionnaire_snapshot: { questions: SnapshotQuestion[]; context?: Omit<SnapshotQuestion, "id">;
    dimensions?: { id: string; label: Record<"zh" | "en", string> }[] };
  dimension_stars: Record<string, number> | null;
  context: unknown;
  dishTastes: DishTaste[];
  dishScores: { itemId: string; stars: number }[];
  hearts: { itemId: string }[];
  comment: string | null;
};

type Props = {
  restaurantId: string;
  userId: string;
  draftVisitId: string;
  reviewId: string;
  visit: { id: string; date: string } | null;
  published: MealSnapshot | null;
  sharedItems: SharedMenuItem[];
  categories: Record<number, string>;
  cuisines: Record<number, string>;
  canSave: boolean;
  menuLoaded: boolean;
  scannerConfigured: boolean;
};

const MAX_MENU_SELECTION = 40;
const card = "flex flex-col gap-3 rounded-card border border-line bg-paper p-4";
const outlineButton = "min-h-10 rounded-full border border-line px-4 py-2 text-sm font-semibold disabled:opacity-50";

export function MealReviewFlow(props: Props) {
  const t = useTranslations("mealReview");
  const locale = useLocale() === "zh" ? "zh" : "en";
  const router = useRouter();
  const [draftIds] = useState({ visitId: props.draftVisitId, reviewId: props.reviewId });
  const [visitId, setVisitId] = useState(props.visit?.id ?? null);
  const [date, setDate] = useState(props.visit?.date ?? "");
  const [today, setToday] = useState("");
  const [answers, setAnswers] = useState<Partial<AnswersV3>>({});
  const [dimensions, setDimensions] = useState<MealReviewInput["dimensions"]>({});
  const [dishTastes, setDishTastes] = useState<DishTaste[]>(props.published?.dishTastes ?? []);
  const [comment, setComment] = useState("");
  const [sharedItems, setSharedItems] = useState(props.sharedItems);
  const [removeError, setRemoveError] = useState<{ id: string; message: "alreadyReviewed" | "deleteFailed" } | null>(null);
  const [menuInput, setMenuInput] = useState("");
  const [draftItems, setDraftItems] = useState<MenuCandidate[]>([]);
  const [hearts, setHearts] = useState<string[]>(props.published?.hearts.map(h => h.itemId) ?? []);
  const [dishScores, setDishScores] = useState<Record<string, number>>(() =>
    Object.fromEntries((props.published?.dishScores ?? []).map(s => [s.itemId, s.stars])));

  function selectDishScore(id: string, stars: number) {
    setDishScores(current => {
      const next = { ...current };
      if (stars) next[id] = stars;
      else delete next[id];
      return next;
    });
  }
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [sharing, startSharing] = useTransition();
  const [scoring, startScoring] = useTransition();
  const [publishing, startPublishing] = useTransition();
  const [menuNotice, setMenuNotice] = useState<"saved" | "invalid" | "member" | "unavailable" | "unknown" | null>(null);
  const [publishError, setPublishError] = useState<"invalid" | "member" | "unavailable" | "unknown" | null>(null);

  useEffect(() => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
    setToday(local);
    if (!props.visit) setDate(value => value || local);
  }, [props.visit]);

  const score = completeAnswers(answers) ? scoreMealV4(answers, dimensions) : null;
  const pending = sharing || publishing || scoring;
  const canCommit = props.canSave && props.menuLoaded && Boolean(visitId || date);
  const canPublish = canCommit && !draftItems.length && !photoBusy && score !== null;
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });

  function target(): MealTarget {
    return visitId
      ? { restaurantId: props.restaurantId, visitId, newVisitId: null, visitedOn: null }
      : { restaurantId: props.restaurantId, visitId: null, newVisitId: draftIds.visitId, visitedOn: date };
  }

  function addCandidates(candidates: MenuCandidate[]) {
    const used = new Set(sharedItems.map(item => dishKey(item.name)));
    setMenuNotice(null);
    setDraftItems(previous => {
      const byName = new Map(previous.map(item => [dishKey(item.name), item]));
      for (const candidate of candidates) {
        const name = normalizeDishName(candidate.name);
        const key = dishKey(name);
        if (key && !used.has(key)) byName.set(key, { ...candidate, name });
      }
      return [...byName.values()].slice(0, MAX_MENU_SELECTION);
    });
  }

  function confirmMenu() {
    setMenuNotice(null);
    startSharing(async () => {
      try {
        const result = await saveMealMenu(target(), draftItems);
        if ("error" in result) return setMenuNotice(result.error);
        if (!visitId) window.history.replaceState(null, "", `/r/${props.restaurantId}/review?visit=${result.visitId}`);
        setVisitId(result.visitId);
        setSharedItems(result.items);
        setDraftItems([]);
        setMenuNotice("saved");
      } catch {
        setMenuNotice("unknown");
      }
    });
  }

  function removeItem(item: SharedMenuItem) {
    if (!visitId || !window.confirm(t("deleteConfirm", { name: item.name }))) return;
    setRemoveError(null);
    startSharing(async () => {
      try {
        const result = await removeSharedDish(props.restaurantId, visitId, item.id);
        if (result !== "removed") return setRemoveError({ id: item.id, message: result });
        setSharedItems(current => current.filter(dish => dish.id !== item.id));
        setHearts(current => current.filter(id => id !== item.id));
        selectDishScore(item.id, 0);
        setDishTastes(current => current.filter(answer => answer.itemId !== item.id));
      } catch {
        setRemoveError({ id: item.id, message: "deleteFailed" });
      }
    });
  }

  function publish() {
    if (!completeAnswers(answers) || !canPublish) return;
    const completed = answers;
    setPublishError(null);
    startPublishing(async () => {
      try {
        const result = await publishMealReview({
          target: target(), reviewId: draftIds.reviewId, answers: completed, dimensions, dishTastes, dishScores, comment, heartIds: hearts,
          photos: photos.map(({ path, width, height }) => ({ path, width, height })),
        });
        if ("error" in result) return setPublishError(result.error);
        router.replace(`/r/${props.restaurantId}?reviewed=1`);
      } catch {
        setPublishError("unknown");
      }
    });
  }

  function tagLabel(item: { categoryId?: number | null; cuisineId?: number | null }) {
    return [item.categoryId && props.categories[item.categoryId], item.cuisineId && props.cuisines[item.cuisineId]]
      .filter(Boolean).join(" · ");
  }

  return (
    <div className="flex flex-col gap-4">
      {visitId ? (
        <div className="flex items-center justify-between gap-3 text-sm">
          <time dateTime={date} className="text-ink-soft">{dateFormat.format(new Date(`${date}T00:00:00Z`))}</time>
          <button type="button" disabled={pending || photoBusy}
            onClick={() => window.location.assign(`/r/${props.restaurantId}/review?visit=new`)}
            className="py-2 font-semibold text-tomato-dark disabled:opacity-50">{t("newMeal")}</button>
        </div>
      ) : (
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold">{t("mealDate")}</span>
            <input type="date" className={inputClass} value={date} onChange={event => setDate(event.target.value)}
              disabled={pending} min="2000-01-01" max={today || undefined} required />
          </label>
      )}

      {!props.canSave && <p role="status" className="rounded-card bg-saffron/15 p-3 text-sm">{t("errors.unavailable")}</p>}
      {!props.menuLoaded && props.canSave && <p role="alert" className="rounded-card bg-tomato/10 p-3 text-sm">{t("errors.menuLoad")}</p>}

      <section className={card} aria-labelledby="shared-meal-menu">
        <h2 id="shared-meal-menu" className="text-lg font-bold">{t("sharedMenu")}</h2>
        {sharedItems.length > 0 && !props.published && <p className="text-xs text-ink-soft">{t("dishScoreHint")}</p>}
        {sharedItems.length > 0 ? (
            <ul className="divide-y divide-line">
              {sharedItems.map(item => {
                const hearted = hearts.includes(item.id);
                const tags = tagLabel(item);
                const stars = dishScores[item.id] ?? 0;
                return (
                  <SwipeDishRow key={item.id} name={item.name} disabled={pending || !props.canSave}
                    onDecrease={props.published || !stars ? undefined : settled => startScoring(async () => {
                      await settled;
                      selectDishScore(item.id, stars - 1);
                    })}
                    onRemove={() => removeItem(item)} deleteLabel={t("removeDish", { name: item.name })} deleteText={t("deleteItem")}>
                    <div className="flex min-h-10 items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium wrap-break-word">{item.name}</p>
                      {tags && <p className="text-xs text-ink-soft">{tags}</p>}
                    </div>
                    {props.published ? dishScores[item.id] && <span className="text-sm font-semibold text-ink-soft" aria-label={t("dishPoints", { n: stars })}>★ × {stars}</span> :
                      <button type="button" disabled={pending} aria-label={t("dishScoreStep", { name: item.name, n: stars })}
                        aria-keyshortcuts="ArrowLeft" onKeyDown={e => {
                          if (e.key === "ArrowLeft") { e.preventDefault(); selectDishScore(item.id, Math.max(0, stars - 1)); }
                        }}
                        onClick={() => selectDishScore(item.id, Math.min(5, stars + 1))}
                        className={"h-10 w-16 shrink-0 rounded-full border text-sm font-semibold tabular-nums focus-visible:ring-2 " +
                          (stars ? "border-tomato/35 bg-tomato/5 text-tomato-dark" : "border-line text-ink-soft")}>
                        <span aria-hidden="true">★ × {stars}</span>
                      </button>}
                    {(!props.published || hearted) && (
                      <button type="button" aria-label={t("recommend", { name: item.name })} aria-pressed={hearted}
                        disabled={Boolean(props.published) || pending || (!hearted && hearts.length >= MAX_MENU_SELECTION)}
                        className="min-h-9 shrink-0 rounded-full border border-tomato/35 bg-tomato/5 px-2.5 text-xs font-bold text-tomato-dark aria-pressed:border-tomato-dark aria-pressed:bg-tomato-dark aria-pressed:text-white"
                        onClick={() => setHearts(current => hearted ? current.filter(id => id !== item.id) : [...current, item.id])}>
                        <span aria-hidden="true">{hearted ? "♥ " : "♡ "}</span>{t(hearted ? "pickedRecommend" : "pickRecommend")}
                      </button>
                    )}
                    </div>
                    {removeError?.id === item.id && <p role="alert" className="text-sm text-tomato-dark">{t(removeError.message)}</p>}
                    {item.tasteKind && (item.tasteKind !== "seasoning" || props.published) && <DishTasteOptions item={item} kind={item.tasteKind}
                      value={dishTastes.find(answer => answer.itemId === item.id)} disabled={pending} published={Boolean(props.published)}
                      onChange={answer => setDishTastes(current => {
                        const others = current.filter(row => row.itemId !== item.id);
                        return answer.fit === null && answer.intensity === null ? others : [...others, answer];
                      })} />}
                  </SwipeDishRow>
                );
              })}
            </ul>
        ) : <p className="text-sm text-ink-soft">{t("noDishes")}</p>}

        {props.canSave && props.menuLoaded && (
          <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
            <MenuScanner configured={props.scannerConfigured}
              onAdd={items => addCandidates(items.map(item => ({ ...item, source: "menu_scan" })))} />
            <form className="flex items-end gap-2" onSubmit={event => {
              event.preventDefault();
              addCandidates([{ name: menuInput, source: "manual" }]);
              setMenuInput("");
            }}>
              <label className="flex min-w-0 flex-1 flex-col gap-1.5">
                <span className="text-sm font-semibold">{t("dishName")}</span>
                <input className={inputClass} value={menuInput} maxLength={80} onChange={event => setMenuInput(event.target.value)} />
              </label>
              <button type="submit" disabled={!normalizeDishName(menuInput)} className={outlineButton}>{t("addDish")}</button>
            </form>
            {draftItems.length > 0 && (
              <section className="flex flex-col gap-2 rounded-xl border border-line bg-cream/60 p-3">
                <h3 className="text-sm font-bold">{t("waitingDishes")}</h3>
                <ul>
                  {draftItems.map(item => (
                    <SwipeDishRow key={dishKey(item.name)} name={item.name} disabled={pending}
                      deleteText={t("deleteItem")} deleteLabel={t("removeDish", { name: item.name })}
                      onRemove={() => setDraftItems(items => items.filter(other => dishKey(other.name) !== dishKey(item.name)))}>
                      <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 text-sm wrap-break-word">{item.name}</span>
                      {tagLabel(item) && <span className="text-xs text-ink-soft">{tagLabel(item)}</span>}
                      </div>
                    </SwipeDishRow>
                  ))}
                </ul>
                <button type="button" disabled={!canCommit || pending} onClick={confirmMenu} className={`${outlineButton} self-start bg-ink text-paper`}>
                  {sharing ? t("sharingMenu") : t("confirmMenu")}
                </button>
              </section>
            )}
            {menuNotice && (menuNotice === "saved"
              ? <p role="status" className="text-sm text-basil">{t("menuSaved")}</p>
              : <p role="alert" className="text-sm text-tomato-dark">{t(`errors.${menuNotice}`)}</p>)}
          </fieldset>
        )}
      </section>

      {props.published ? <PublishedMeal review={props.published} /> : (
        <form className="flex flex-col gap-4" onSubmit={event => { event.preventDefault(); publish(); }}>
          <section className={card} aria-labelledby="meal-questions">
            <h2 id="meal-questions" className="text-lg font-bold">{t("questions")}</h2>
            {questionsV3.map(question => (
              <fieldset key={question.id} disabled={pending} className="mt-1 grid min-w-0 grid-cols-3 gap-1.5">
                <legend className="mb-2 font-semibold">{question.prompt[locale]}</legend>
                {question.options.map(option => (
                  <label key={option.id} className="flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-line px-1 py-2.5 has-checked:border-tomato has-checked:bg-tomato/5">
                    <input type="radio" name={question.id} value={option.id} checked={answers[question.id] === option.id}
                      onChange={() => setAnswers(previous => ({ ...previous, [question.id]: option.id }))} className="accent-tomato" required />
                    <span className="text-sm">{option.label[locale]}</span>
                  </label>
                ))}
              </fieldset>
            ))}
            {dimensionIdsV4.map(id => (
              <div key={id} role="radiogroup" aria-label={t(id)} className="flex items-center justify-between">
                <span className="text-sm font-semibold">{t(id)}</span>
                <div className="flex">{[1, 2, 3, 4, 5].map(n => (
                  <label key={n} className="relative cursor-pointer">
                    <input type="radio" className="peer sr-only" name={"stars-" + id} value={n}
                      aria-label={t("dishPoints", { n })} disabled={pending} checked={dimensions[id] === n} required
                      onChange={() => setDimensions(current => ({ ...current, [id]: n }))} />
                    <span aria-hidden="true" className={"inline-grid size-9 place-items-center rounded-md text-3xl peer-focus-visible:ring-2 " +
                      ((dimensions[id] ?? 0) >= n ? "text-tomato" : "text-line")}>★</span>
                  </label>
                ))}</div>
              </div>
            ))}
            <MealStars score={score} />
          </section>

          <section className={card} aria-label={t("extras")}>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">{t("comment")}</span>
              <textarea rows={3} className={inputClass} maxLength={MAX_COMMENT} value={comment}
                disabled={pending} onChange={event => setComment(event.target.value)} />
            </label>
            {props.canSave && (
              <fieldset disabled={pending} className="mt-3">
                <legend className="mb-2 text-sm font-semibold">{t("photos")}</legend>
                <PhotoPicker meal userId={props.userId} reviewId={draftIds.reviewId} photos={photos} setPhotos={setPhotos} onBusyChange={setPhotoBusy} />
              </fieldset>
            )}
          </section>

          {draftItems.length > 0 && <p className="text-sm text-ink-soft">{t("unconfirmed")}</p>}
          {photoBusy && <p role="status" className="text-sm text-ink-soft">{t("errors.photoBusy")}</p>}
          {publishError && <p role="alert" className="text-sm text-tomato-dark">{t(`errors.${publishError}`)}</p>}
          <button type="submit" disabled={!canPublish || pending}
            className="min-h-11 rounded-full bg-tomato-dark px-5 py-3 font-semibold text-paper disabled:opacity-50">
            {publishing ? t("publishing") : t("publish")}
          </button>
        </form>
      )}
    </div>
  );
}

function MealStars({ score }: { score: number | null }) {
  const t = useTranslations("mealReview");
  return <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3" aria-live="polite">
    <span className="relative inline-block whitespace-nowrap text-2xl leading-none text-line" aria-hidden="true">
      ★★★★★<span className="absolute inset-y-0 left-0 overflow-hidden text-tomato" style={{ width: (score ?? 0) * 20 + "%" }}>★★★★★</span>
    </span>
    <span className="text-sm font-semibold">{score === null ? t("awaitScore") : t("finalScore") + " · " + t("score", { score: score.toFixed(1) })}</span>
  </div>;
}

function PublishedMeal({ review }: { review: MealSnapshot }) {
  const t = useTranslations("mealReview");
  const locale = useLocale() === "zh" ? "zh" : "en";
  const answers = review.answers && typeof review.answers === "object" && !Array.isArray(review.answers)
    ? review.answers as Record<string, unknown> : {};
  const snapshot = review.questionnaire_snapshot;
  const entries = (snapshot?.questions ?? []).flatMap(question => {
    const option = question.options.find(option => option.id === answers[question.id]);
    return option ? [{ id: question.id, question: question.prompt[locale], answer: option.label[locale] }] : [];
  });
  const context = snapshot?.context?.options.find(option => option.id === review.context);
  for (const dim of snapshot?.dimensions ?? []) {
    const stars = review.dimension_stars?.[dim.id];
    if (stars) entries.push({ id: dim.id, question: dim.label[locale], answer: t("dishPoints", { n: stars }) });
  }
  if (context && snapshot.context) {
    entries.push({ id: "context", question: snapshot.context.prompt[locale], answer: context.label[locale] });
  }

  return (
    <section className={card} aria-labelledby="published-meal-score">
      <h2 id="published-meal-score" className="text-lg font-bold">{t("published")}</h2>
      <MealStars score={Number(review.score)} />
      {entries.length > 0 && (
        <dl className="space-y-3">
          {entries.map(entry => (
            <div key={entry.id}>
              <dt className="text-sm font-semibold">{entry.question}</dt>
              <dd className="text-sm text-ink-soft">{entry.answer}</dd>
            </div>
          ))}
        </dl>
      )}
      {review.comment && <p className="text-sm whitespace-pre-wrap wrap-break-word">{review.comment}</p>}
    </section>
  );
}
