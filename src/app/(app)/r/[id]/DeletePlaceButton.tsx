"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { removeOwnRestaurant } from "../actions";

export function DeletePlaceButton({ id, name }: { id: string; name: string }) {
  const t = useTranslations("deletePlace");
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<"shared" | "unavailable" | "failed" | null>(null);
  const [pending, startTransition] = useTransition();
  function remove() {
    setError(null);
    startTransition(async () => {
      try {
        const status = await removeOwnRestaurant(id);
        if (status === "removed") router.replace("/");
        else setError(status);
      } catch { setError("failed"); }
    });
  }
  return (
    <section className="border-t border-line pt-4">
      {confirming ? <div className="rounded-card border border-line bg-paper p-4">
        <h2 className="font-bold">{t("confirm", { name })}</h2>
        <p className="my-2 text-sm text-ink-soft">{t("explain")}</p>
        {error && <p role="alert" className="my-2 text-sm text-tomato-dark">{t(error)}</p>}
        <div className="flex gap-3">
          <button type="button" disabled={pending} onClick={() => { setConfirming(false); setError(null); }} className="rounded-full border border-line px-4 py-2">{t("cancel")}</button>
          <button type="button" disabled={pending} onClick={remove} className="rounded-full bg-tomato-dark px-4 py-2 text-white disabled:opacity-50">{t(pending ? "busy" : "remove")}</button>
        </div>
      </div> : <button type="button" onClick={() => setConfirming(true)} className="py-2 text-sm font-semibold text-tomato-dark">{t("remove")}</button>}
    </section>
  );
}
