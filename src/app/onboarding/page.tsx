/**
 * 首次登录后填写昵称，没有邀请链接时填写邀请码。
 * 头像默认使用 Google 头像，之后可以在"设置"里换。
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCurrentProfile, getCurrentUser } from "@/lib/auth";
import { INVITE_COOKIE } from "@/lib/invite";
import { OnboardingForm } from "./OnboardingForm";

export default async function OnboardingPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (await getCurrentProfile()) redirect("/"); // 已经是成员

  const t = await getTranslations("onboarding");
  const inviteCode = (await cookies()).get(INVITE_COOKIE)?.value ?? null;

  // Google 登录会提供名字和头像
  const meta = user.user_metadata ?? {};
  const defaultNickname = String(meta.full_name ?? meta.name ?? "").slice(0, 30);
  const avatarUrl = (meta.avatar_url ?? meta.picture ?? null) as string | null;

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pt-8 pb-safe">
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      <p className="mt-1 mb-6 text-ink-soft">{t("subtitle")}</p>
      <OnboardingForm defaultNickname={defaultNickname} avatarUrl={avatarUrl} inviteCode={inviteCode} />
    </main>
  );
}
