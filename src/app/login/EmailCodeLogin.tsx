"use client";

/**
 * 邮箱验证码登录（给没有 Google 账号的朋友）：
 *   1. 输入邮箱 → Supabase 发送一封带验证码的邮件
 *   2. 输入验证码 → 验证成功，浏览器里写好登录 cookie
 *   3. 跳到 /auth/complete，由服务器决定去首页还是 onboarding
 * 不存在任何密码。
 */
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { inputClass } from "@/components/form";
import { createClient } from "@/lib/supabase/client";

const RESEND_SECONDS = 60; // 重发验证码前要等待的秒数

type Step = "email" | "code";
type ErrorKey = "invalidEmail" | "rateLimit" | "sendFailed" | "wrongCode";

export function EmailCodeLogin() {
  const t = useTranslations("login.email");
  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // 重发倒计时
  useEffect(() => {
    if (cooldown <= 0) return;
    const id = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(id);
  }, [cooldown]);

  async function sendCode() {
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("invalidEmail");
      return;
    }
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOtp({
      email: trimmed,
      options: {
        shouldCreateUser: true, // 新朋友第一次登录时自动建立登录账号
        // 邮件里如果是"登录链接"（未配置自定义邮件模板时的默认邮件），点击后回到这里完成登录。
        // 注意：要在发起登录的同一个浏览器里打开链接才有效。
        emailRedirectTo: `${window.location.origin}/auth/callback`,
      },
    });
    setBusy(false);
    if (error) {
      setError(error.status === 429 ? "rateLimit" : "sendFailed");
      return;
    }
    setEmail(trimmed);
    setStep("code");
    setCooldown(RESEND_SECONDS);
  }

  async function verifyCode() {
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({
      email,
      token: code.trim(),
      type: "email",
    });
    if (error) {
      setBusy(false);
      setError("wrongCode");
      return;
    }
    // 整页跳转，让服务器读到新的登录 cookie
    window.location.assign("/auth/complete");
  }

  if (step === "email") {
    return (
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          sendCode();
        }}
      >
        <input
          type="email"
          inputMode="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t("placeholder")}
          className={inputClass}
        />
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-full bg-ink py-4 text-lg font-semibold text-cream disabled:opacity-60"
        >
          {busy ? t("sending") : t("sendCode")}
        </button>
        {error && <p className="text-center text-sm text-tomato">{t(`errors.${error}`)}</p>}
      </form>
    );
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        verifyCode();
      }}
    >
      <p className="text-center text-sm text-ink-soft">{t("sentTo", { email })}</p>
      <input
        // one-time-code：iPhone / 安卓会在键盘上方直接提示邮件里的验证码
        autoComplete="one-time-code"
        inputMode="numeric"
        pattern="[0-9]*"
        maxLength={8}
        required
        autoFocus
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        placeholder="123456"
        className={`${inputClass} text-center text-2xl tracking-[0.4em]`}
      />
      <button
        type="submit"
        disabled={busy || code.length < 6}
        className="w-full rounded-full bg-tomato py-4 text-lg font-semibold text-paper disabled:opacity-60"
      >
        {busy ? t("verifying") : t("verify")}
      </button>
      {error && <p className="text-center text-sm text-tomato">{t(`errors.${error}`)}</p>}
      <div className="flex justify-between text-sm text-ink-soft">
        <button
          type="button"
          onClick={() => {
            setStep("email");
            setCode("");
            setError(null);
          }}
          className="py-2"
        >
          ← {t("changeEmail")}
        </button>
        <button type="button" onClick={sendCode} disabled={cooldown > 0 || busy} className="py-2 disabled:opacity-50">
          {cooldown > 0 ? t("resendIn", { seconds: cooldown }) : t("resend")}
        </button>
      </div>
    </form>
  );
}
