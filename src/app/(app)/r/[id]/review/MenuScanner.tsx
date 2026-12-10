"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { compressImage, IMAGE_PRESETS } from "@/lib/image";
import type { MenuDish } from "@/lib/menu-recognition";
import { scanMenu } from "./scan-menu";

export function MenuScanner({ configured, onAdd }: { configured: boolean; onAdd: (dishes: MenuDish[]) => void }) {
  const t = useTranslations("menuScan");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function scan(file: File) {
    setMessage("");
    setBusy(true);
    try {
      const form = new FormData();
      form.set("image", await compressImage(file, IMAGE_PRESETS.menu), "menu.webp");
      const result = await scanMenu(form);
      if ("error" in result) return setMessage(t(result.error));
      if (!result.dishes.length) return setMessage(t("empty"));
      onAdd(result.dishes);
      setMessage(t("added"));
    } catch {
      setMessage(t("failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <button type="button" disabled={busy || !configured} onClick={() => input.current?.click()}
        className="rounded-full border border-line px-4 py-2 text-sm font-semibold disabled:opacity-60">
        {busy ? t("reading") : t("scan")}
      </button>
      <input type="file" ref={input} hidden accept="image/*" onChange={e => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (file) void scan(file);
      }} />
      {!configured && <p className="mt-1.5 text-xs text-ink-soft">{t("unconfigured")}</p>}
      {message && <p role="status" className="mt-2 text-sm">{message}</p>}
    </div>
  );
}
