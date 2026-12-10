/**
 * 服务端获取"当前用户 / 当前成员资料"的工具函数。
 *
 * - 用户（user）：用 Google 登录过的人（Supabase Auth 里有记录）。
 * - 成员（member）：兑换过邀请码、在 profiles 表里有资料的人。
 *   只有成员才能看到网站内容。
 *
 * cache() 让同一次页面渲染中多次调用只查一次数据库。
 */
import { cache } from "react";
import { redirect } from "next/navigation";
import { hasSupabaseEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/server";
import type { Profile } from "@/lib/types";

export const getCurrentUser = cache(async () => {
  if (!hasSupabaseEnv()) return null; // 还没配置 Supabase：当作未登录
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const user = await getCurrentUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("*").eq("id", user.id).maybeSingle();
  // 读资料出错（例如数据库权限没配好）时打印到终端，方便排查；不会打印任何密钥
  if (error) console.error("[getCurrentProfile]", error.code, error.message);
  return (data as Profile | null) ?? null;
});

/**
 * 在需要"必须是成员"的页面开头调用：
 *   未登录 → 跳到登录页；已登录但还没资料 → 跳到 onboarding。
 */
export async function requireMember() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const profile = await getCurrentProfile();
  if (!profile) redirect("/onboarding");
  return { user, profile };
}
