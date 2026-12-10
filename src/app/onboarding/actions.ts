"use server";

/**
 * 提交 onboarding 表单：兑换邀请码、创建资料并进入首页。
 */
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getLocale } from "next-intl/server";
import { INVITE_COOKIE, normalizeInviteCode } from "@/lib/invite";
import { createClient } from "@/lib/supabase/server";

/** 返回给表单显示的错误（对应 messages 里 onboarding.errors.* 的 key） */
export type OnboardingState = { error?: "nickname" | "invalidInvite" | "unknown" } | undefined;

export async function completeOnboarding(
  _prev: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  const nickname = String(formData.get("nickname") ?? "").trim();
  const avatarUrl = String(formData.get("avatar_url") ?? "") || null;
  const store = await cookies();
  // 邀请码：优先用表单里填的，其次用邀请链接存下的 cookie
  const code = normalizeInviteCode(
    String(formData.get("invite_code") ?? "") || store.get(INVITE_COOKIE)?.value,
  );

  if (nickname.length < 1 || nickname.length > 30) return { error: "nickname" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // 数据库函数会检查邀请码、创建资料、和邀请人互加好友（见 SQL 13.2）
  const { error } = await supabase.rpc("redeem_invitation", {
    p_code: code,
    p_nickname: nickname,
    p_avatar_url: avatarUrl,
  });
  if (error) {
    console.error("[completeOnboarding] redeem_invitation", error.code, error.message);
    return { error: error.message.includes("invalid_invitation") ? "invalidInvite" : "unknown" };
  }

  // 资料创建成功后，保存当前界面语言
  const { error: updateError } = await supabase
    .from("profiles")
    .update({ locale: await getLocale() })
    .eq("id", user.id);
  if (updateError) console.error("[completeOnboarding] update profile", updateError.code, updateError.message);

  store.delete(INVITE_COOKIE);
  redirect("/");
}
