/**
 * 设置页：/settings
 * 个人资料（头像、昵称、语言、默认可见范围）+ 我的邀请码 + 退出登录。
 */
import { getLocale, getTranslations } from "next-intl/server";
import { requireMember } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Invitation } from "@/lib/types";
import { AvatarUploader } from "./AvatarUploader";
import { InvitationList } from "./InvitationList";
import { ProfileForm } from "./ProfileForm";

export default async function SettingsPage() {
  const { profile } = await requireMember();
  const t = await getTranslations("settings");
  const locale = await getLocale();

  const supabase = await createClient();
  const { data: invitations } = await supabase
    .from("invitations")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(20);

  return (
    <main className="flex flex-col gap-10 pt-4 pb-8">
      <section className="flex flex-col gap-6">
        <h1 className="text-2xl font-bold">{t("title")}</h1>
        <AvatarUploader userId={profile.id} avatarUrl={profile.avatar_url} nickname={profile.nickname} />
        {/* key 让语言切换后表单重新加载默认值 */}
        <ProfileForm key={locale} profile={profile} />
      </section>

      <section id="invitations" className="flex scroll-mt-20 flex-col gap-3">
        <h2 className="text-xl font-bold">{t("invitationsTitle")}</h2>
        <p className="text-sm text-ink-soft">{t("invitationsHint")}</p>
        <InvitationList invitations={(invitations ?? []) as Invitation[]} />
      </section>

      <form action="/auth/signout" method="post">
        <button type="submit" className="w-full rounded-full border border-line py-3 text-ink-soft">
          {t("signOut")}
        </button>
      </form>
    </main>
  );
}
