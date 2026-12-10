"use server";

/**
 * 设置页的服务端操作：更新资料、更新头像、创建 / 作废邀请码。
 * 所有写操作都以当前用户身份执行，数据库 RLS 保证只能改自己的数据。
 */
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { isLocale, LOCALE_COOKIE } from "@/i18n/config";
import { createClient } from "@/lib/supabase/server";


export type ProfileState = { ok?: boolean; error?: "nickname" | "unknown" } | undefined;

export async function updateProfile(_prev: ProfileState, formData: FormData): Promise<ProfileState> {
  const nickname = String(formData.get("nickname") ?? "").trim();
  const locale = String(formData.get("locale") ?? "");

  if (nickname.length < 1 || nickname.length > 30) return { error: "nickname" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "unknown" };

  const { error } = await supabase
    .from("profiles")
    .update({
      nickname,
      ...(isLocale(locale) ? { locale } : {}),
    })
    .eq("id", user.id);
  if (error) return { error: "unknown" };

  // 语言改了的话，同步到 cookie，界面立刻切换
  if (isLocale(locale)) {
    (await cookies()).set(LOCALE_COOKIE, locale, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  }

  revalidatePath("/", "layout");
  return { ok: true };
}

/** 头像已由浏览器上传到 Storage，这里只保存它的网址 */
export async function updateAvatar(avatarUrl: string) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;
  // 只接受我们自己 Supabase 存储桶里的地址
  const prefix = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/avatars/${user.id}/`;
  if (!avatarUrl.startsWith(prefix)) return;

  await supabase.from("profiles").update({ avatar_url: avatarUrl }).eq("id", user.id);
  revalidatePath("/", "layout");
}

/** 新建邀请码。maxUses：1 = 一次性链接；10 = 可以发到群里给多人用 */
export async function createInvitation(maxUses: number) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return;

  await supabase.from("invitations").insert({
    inviter_id: user.id,
    max_uses: maxUses === 10 ? 10 : 1,
  });
  revalidatePath("/settings");
}

export async function revokeInvitation(id: string) {
  const supabase = await createClient();
  await supabase.from("invitations").update({ revoked_at: new Date().toISOString() }).eq("id", id);
  revalidatePath("/settings");
}
