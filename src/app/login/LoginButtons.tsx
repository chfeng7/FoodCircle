"use client";

/**
 * Google / Apple 登录按钮。
 * 点击后跳转到 Google 的登录页，登录成功后回到 /auth/callback。
 */
import { useTranslations } from "next-intl";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

// Apple 登录需要 Apple 开发者账号，配置好之后把这个环境变量设为 true 即可显示按钮
const APPLE_ENABLED = process.env.NEXT_PUBLIC_ENABLE_APPLE_LOGIN === "true";

export function LoginButtons() {
  const t = useTranslations("login");
  const [loading, setLoading] = useState<"google" | "apple" | null>(null);
  const [error, setError] = useState(false);

  async function signIn(provider: "google" | "apple") {
    setLoading(provider);
    setError(false);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        // 用当前网址的域名，本地 / 局域网 / 线上都能用
        redirectTo: `${window.location.origin}/auth/callback`,
        // 每次都让用户选择 Google 账号（家里共用电脑时有用）
        queryParams: provider === "google" ? { prompt: "select_account" } : undefined,
      },
    });
    // 成功时浏览器已经跳走了；只有失败才会走到这里
    if (error) {
      setError(true);
      setLoading(null);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        onClick={() => signIn("google")}
        disabled={loading !== null}
        className="flex w-full items-center justify-center gap-3 rounded-full border border-line bg-paper py-4 text-lg font-semibold disabled:opacity-60"
      >
        <GoogleIcon />
        {loading === "google" ? t("redirecting") : t("google")}
      </button>

      {APPLE_ENABLED && (
        <button
          type="button"
          onClick={() => signIn("apple")}
          disabled={loading !== null}
          className="flex w-full items-center justify-center gap-3 rounded-full bg-ink py-4 text-lg font-semibold text-cream disabled:opacity-60"
        >
          <span aria-hidden></span>
          {loading === "apple" ? t("redirecting") : t("apple")}
        </button>
      )}

      {error && <p className="text-center text-sm text-tomato">{t("error")}</p>}
    </div>
  );
}

function GoogleIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}
