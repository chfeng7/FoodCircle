/**
 * 邀请落地页：/invite/ABCD1234
 * 显示"谁邀请了你"，点按钮后去 Google 登录。
 * 这个页面不需要登录就能打开。
 */
import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Avatar } from "@/components/Avatar";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { getCurrentProfile } from "@/lib/auth";
import { normalizeInviteCode } from "@/lib/invite";
import { createClient } from "@/lib/supabase/server";
import { acceptInvite } from "./actions";

type Preview = { valid: boolean; inviter_nickname: string; inviter_avatar_url: string | null };

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = await params;
  const code = normalizeInviteCode(rawCode);
  const t = await getTranslations("invite");

  // 已经是成员的人打开邀请链接：直接提示回首页
  const profile = await getCurrentProfile();

  const supabase = await createClient();
  const { data } = await supabase.rpc("get_invitation_preview", { p_code: code });
  const preview = (data as Preview[] | null)?.[0];

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pt-6 pb-safe">
      <header className="flex justify-end">
        <LanguageSwitcher />
      </header>

      <div className="flex flex-1 flex-col items-center justify-center text-center">
        {profile ? (
          <>
            <p className="text-lg">{t("alreadyMember")}</p>
            <Link href="/" className="mt-6 text-tomato underline">
              {t("goHome")}
            </Link>
          </>
        ) : preview?.valid ? (
          <>
            <Avatar src={preview.inviter_avatar_url} name={preview.inviter_nickname} size={88} />
            <h1 className="mt-6 text-2xl font-bold leading-snug">
              {t("title", { name: preview.inviter_nickname })}
            </h1>
            <p className="mt-3 text-ink-soft">{t("subtitle")}</p>
          </>
        ) : (
          <>
            <p className="text-5xl" aria-hidden>
              🥲
            </p>
            <h1 className="mt-4 text-xl font-bold">{t("invalidTitle")}</h1>
            <p className="mt-2 text-ink-soft">{t("invalidBody")}</p>
          </>
        )}
      </div>

      {/* 主按钮放在屏幕下方，方便单手点击 */}
      {!profile && preview?.valid && (
        <form action={acceptInvite.bind(null, code)}>
          <button
            type="submit"
            className="w-full rounded-full bg-tomato py-4 text-lg font-semibold text-paper active:bg-tomato-dark"
          >
            {t("accept")}
          </button>
        </form>
      )}
    </main>
  );
}
