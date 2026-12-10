"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { INVITE_COOKIE, normalizeInviteCode } from "@/lib/invite";

/**
 * "接受邀请"按钮：把邀请码存进 cookie（7 天有效），然后去登录。
 * 登录回来后，onboarding 页面会读取这个 cookie 完成注册。
 */
export async function acceptInvite(code: string) {
  const store = await cookies();
  store.set(INVITE_COOKIE, normalizeInviteCode(code), {
    path: "/",
    httpOnly: true, // 网页脚本读不到，更安全
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 7,
  });
  redirect("/login");
}
