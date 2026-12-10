"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toggleWishlist } from "../r/actions";

export function RemoveWishlistButton({
  restaurantId,
  restaurantName,
}: {
  restaurantId: string;
  restaurantName: string;
}) {
  const t = useTranslations("wishlistPage");
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  function remove() {
    setFailed(false);
    startTransition(async () => {
      try {
        setFailed(await toggleWishlist(restaurantId, false));
      } catch {
        setFailed(true);
      }
    });
  }

  return (
    <div className="max-w-32 shrink-0 text-right">
      <button
        type="button"
        disabled={pending}
        aria-label={t("removeRestaurant", { name: restaurantName })}
        aria-busy={pending}
        onClick={remove}
        className="min-h-11 rounded-full border border-line px-3 text-sm font-medium text-ink-soft hover:bg-cream disabled:opacity-60"
      >
        {pending ? t("removing") : t("remove")}
      </button>
      {failed && <p role="alert" className="mt-1 text-xs text-tomato-dark">{t("removeError")}</p>}
    </div>
  );
}
