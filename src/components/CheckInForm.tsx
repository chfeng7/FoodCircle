"use client";

import { useTranslations } from "next-intl";
import { useActionState, useEffect, useState } from "react";
import { checkIn, joinMeal } from "@/app/(app)/r/actions";
import { inputClass, SubmitButton } from "@/components/form";

/** 用户手机上的"今天"（不用服务器时间，避免时区差一天） */
function localToday() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function CheckInForm({ restaurantId, canShare }: { restaurantId: string; canShare: boolean }) {
  const t = useTranslations("checkin");
  const [state, formAction, pending] = useActionState(checkIn, undefined);
  // 日期在浏览器里算（服务器可能在别的时区）；页面加载后再填入
  const [today, setToday] = useState("");
  const [date, setDate] = useState("");
  useEffect(() => {
    const d = localToday();
    setToday(d);
    setDate(d);
  }, []);
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="restaurant_id" value={restaurantId} />

      <label className="block">
        <span className="mb-1.5 block text-sm font-semibold text-ink-soft">{t("date")}</span>
        <input
          type="date"
          name="visited_on"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          max={today || undefined}
          required
          className={inputClass}
        />
      </label>

      {canShare && (
        <>
          <input type="hidden" name="allow_friend_join" value="1" />
          <p className="text-sm text-ink-soft">{t("selfJoinHint")}</p>
        </>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-tomato">
          {t(`errors.${state.error}`)}
        </p>
      )}
      <SubmitButton pending={pending}>{pending ? t("submitting") : t("submit")}</SubmitButton>
    </form>
  );
}

export function JoinMealForm({ restaurantId, meal }: {
  restaurantId: string;
  meal: { visit_id: string; host_name: string; visited_on: string };
}) {
  const t = useTranslations("checkin");
  const [state, action, pending] = useActionState(joinMeal, undefined);
  return (
    <form action={action} className="flex flex-wrap items-center justify-between gap-2">
      <input type="hidden" name="restaurant_id" value={restaurantId} />
      <input type="hidden" name="visit_id" value={meal.visit_id} />
      <span className="text-sm">{meal.host_name} · {meal.visited_on}</span>
      <button disabled={pending} className="rounded-full border border-line px-3 py-2 text-sm font-semibold">{t("join")}</button>
      {state?.error && <p className="w-full text-sm text-tomato" role="alert">{t("joinError")}</p>}
    </form>
  );
}
