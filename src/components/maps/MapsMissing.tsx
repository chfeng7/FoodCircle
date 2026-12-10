"use client";

/** 还没配置 Google 地图 key 时显示的提示 */
import { useTranslations } from "next-intl";

export function MapsMissing({ className = "" }: { className?: string }) {
  const t = useTranslations("map");
  return (
    <div className={`rounded-[var(--radius-card)] border border-line bg-paper p-5 text-sm ${className}`}>
      <p className="text-3xl" aria-hidden>
        🗺️
      </p>
      <p className="mt-2 font-semibold">{t("missingTitle")}</p>
      <p className="mt-1 text-ink-soft">{t("missingBody")}</p>
    </div>
  );
}
