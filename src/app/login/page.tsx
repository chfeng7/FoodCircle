/**
 * 登录页。已登录的人会被送回首页（或 onboarding）。
 * 两种方式：Google 登录、邮箱验证码登录（都不需要密码）。
 */
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { getCurrentUser } from "@/lib/auth";
import { EmailCodeLogin } from "./EmailCodeLogin";
import { LoginButtons } from "./LoginButtons";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const user = await getCurrentUser();
  if (user) redirect("/"); // 首页会再判断是否需要 onboarding

  const { error } = await searchParams;
  const t = await getTranslations();

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pt-6 pb-safe">
      <header className="flex justify-end">
        <LanguageSwitcher />
      </header>

      <div className="flex flex-1 flex-col items-center justify-center py-8 text-center">
        <p className="text-6xl" aria-hidden>
          🍜
        </p>
        <h1 className="mt-4 text-3xl font-bold">{t("app.name")}</h1>
        <p className="mt-3 text-ink-soft">{t("login.inviteOnly")}</p>
        {error && <p className="mt-4 text-sm text-tomato">{t("login.error")}</p>}
      </div>

      <div className="flex flex-col gap-5">
        <LoginButtons />
        <div className="flex items-center gap-3 text-xs text-ink-soft">
          <span className="h-px flex-1 bg-line" />
          {t("login.or")}
          <span className="h-px flex-1 bg-line" />
        </div>
        <EmailCodeLogin />
      </div>
    </main>
  );
}
