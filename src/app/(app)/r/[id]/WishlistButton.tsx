"use client";

/** "想去"按钮：点一下加入清单，再点一下移出 */
import { useTranslations } from "next-intl";
import { useOptimistic, useState, useTransition } from "react";
import { toggleWishlist } from "../actions";

export function WishlistButton({ restaurantId, initial }: { restaurantId: string; initial: boolean }) {
  const t = useTranslations("restaurant");
  const tw = useTranslations("wishlistPage");
  const [on, setOn] = useOptimistic(initial);
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  function toggle() {
    const want = !on;
    setFailed(false);
    startTransition(async () => {
      setOn(want);
      try {
        setFailed((await toggleWishlist(restaurantId, want)) !== want);
      } catch {
        setFailed(true);
      }
    });
  }

  return (
    <div className="flex flex-1 flex-col gap-1">
      <button
        type="button"
        disabled={pending}
        aria-pressed={on}
        onClick={toggle}
        className={`flex-1 rounded-full border py-3 font-semibold ${
          on ? "border-saffron bg-saffron/15 text-ink" : "border-line bg-paper"
        }`}
      >
        {on ? `⭐ ${t("wishlisted")}` : `☆ ${t("wishlist")}`}
      </button>
      {failed && <p role="alert" className="text-sm text-tomato-dark">{tw("saveError")}</p>}
    </div>
  );
}
