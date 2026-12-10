/**
 * 登录成功后的共同步骤（Google 登录和邮箱验证码登录都会用到）：
 *   已是成员 → 恢复语言偏好，进首页
 *   还不是成员 → 去 onboarding 填资料（需要邀请码）
 */
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { LOCALE_COOKIE } from "@/i18n/config";
import type { createClient } from "@/lib/supabase/server";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export async function redirectAfterLogin(supabase: ServerClient, userId: string, origin: string) {
  const { data: profile } = await supabase
    .from("profiles")
    .select("locale")
    .eq("id", userId)
    .maybeSingle();

  if (!profile) {
    return NextResponse.redirect(`${origin}/onboarding`);
  }

  // 换设备登录时，恢复用户保存的界面语言
  const store = await cookies();
  store.set(LOCALE_COOKIE, profile.locale, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  return NextResponse.redirect(`${origin}/`);
}
