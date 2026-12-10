"use client";

/**
 * "我的邀请码"：新建、复制链接、用手机系统分享（微信/WhatsApp 等）、作废。
 */
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import type { Invitation } from "@/lib/types";
import { createInvitation, revokeInvitation } from "./actions";

type Status = "active" | "used" | "expired" | "revoked";

function statusOf(inv: Invitation): Status {
  if (inv.revoked_at) return "revoked";
  if (inv.expires_at && new Date(inv.expires_at) < new Date()) return "expired";
  if (inv.used_count >= inv.max_uses) return "used";
  return "active";
}

export function InvitationList({ invitations }: { invitations: Invitation[] }) {
  const t = useTranslations("invitations");
  const [pending, startTransition] = useTransition();
  const [copied, setCopied] = useState<string | null>(null);

  const linkFor = (code: string) => `${window.location.origin}/invite/${code}`;

  async function share(code: string) {
    const url = linkFor(code);
    // 手机上优先调起系统分享面板；电脑上退回到复制链接
    if (navigator.share) {
      try {
        await navigator.share({ title: "FoodCircle", text: t("shareText"), url });
        return;
      } catch {
        /* 用户取消分享，什么都不做 */
        return;
      }
    }
    await navigator.clipboard.writeText(url);
    setCopied(code);
    setTimeout(() => setCopied(null), 2000);
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-3">
        <button
          type="button"
          disabled={pending}
          onClick={() => startTransition(() => createInvitation(1))}
          className="rounded-2xl bg-tomato py-3 font-semibold text-paper disabled:opacity-60"
        >
          + {t("newSingle")}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => startTransition(() => createInvitation(10))}
          className="rounded-2xl border border-tomato py-3 font-semibold text-tomato disabled:opacity-60"
        >
          + {t("newGroup")}
        </button>
      </div>

      {invitations.length === 0 && <p className="text-sm text-ink-soft">{t("empty")}</p>}

      <ul className="flex flex-col gap-2">
        {invitations.map((inv) => {
          const status = statusOf(inv);
          const active = status === "active";
          return (
            <li
              key={inv.id}
              className={`flex items-center gap-3 rounded-2xl border border-line bg-paper p-3 ${active ? "" : "opacity-50"}`}
            >
              <div className="flex-1">
                <p className="font-mono text-lg tracking-widest">{inv.code}</p>
                <p className="text-xs text-ink-soft">
                  {t(`status.${status}`)} · {t("uses", { used: inv.used_count, max: inv.max_uses })}
                </p>
              </div>
              {active && (
                <>
                  <button
                    type="button"
                    onClick={() => share(inv.code)}
                    className="rounded-full bg-ink px-4 py-2 text-sm text-cream"
                  >
                    {copied === inv.code ? t("copied") : t("share")}
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => {
                      if (confirm(t("revokeConfirm"))) startTransition(() => revokeInvitation(inv.id));
                    }}
                    className="px-2 py-2 text-sm text-ink-soft"
                    aria-label={t("revoke")}
                  >
                    ✕
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
