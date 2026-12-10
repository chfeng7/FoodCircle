"use server";

/**
 * Server Action：切换界面语言。
 * 写进 cookie（立即生效）；如果已登录且是成员，也保存到个人资料（换设备登录后自动恢复）。
 */
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import { isLocale, LOCALE_COOKIE } from "./config";

export async function setLocale(locale: string) {
  if (!isLocale(locale)) return;

  const store = await cookies();
  store.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: 60 * 60 * 24 * 365, // 记住一年
    sameSite: "lax",
  });

  if (hasSupabaseEnv()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    // 不是成员时这条更新什么也不会改（没有对应的资料行）
    if (user) await supabase.from("profiles").update({ locale }).eq("id", user.id);
  }

  // 让所有页面用新语言重新渲染
  revalidatePath("/", "layout");
}
