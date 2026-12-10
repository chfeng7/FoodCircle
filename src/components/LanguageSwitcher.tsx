"use client";

/**
 * 中 / EN 切换按钮。
 * "use client" 表示这个组件在浏览器里运行（因为要响应点击）。
 */
import { useLocale, useTranslations } from "next-intl";
import { useTransition } from "react";
import { setLocale } from "@/i18n/actions";
import { locales } from "@/i18n/config";

export function LanguageSwitcher() {
  const current = useLocale();
  const t = useTranslations("language");
  const [isPending, startTransition] = useTransition();

  return (
    <div
      role="group"
      aria-label={t("label")}
      className="inline-flex rounded-full border border-line bg-paper p-1 text-sm"
    >
      {locales.map((locale) => {
        const active = locale === current;
        return (
          <button
            key={locale}
            type="button"
            disabled={isPending || active}
            aria-pressed={active}
            onClick={() => startTransition(() => setLocale(locale))}
            className={
              "min-h-9 rounded-full px-3 transition-colors " +
              (active ? "bg-ink text-cream" : "text-ink-soft hover:text-ink")
            }
          >
            {t(locale)}
          </button>
        );
      })}
    </div>
  );
}
