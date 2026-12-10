/**
 * 邀请码在"打开邀请链接 → Google 登录 → 填资料"这几步之间
 * 通过这个 cookie 传递（登录会跳转到 Google 再回来，所以不能只放在网址里）。
 */
export const INVITE_COOKIE = "fc_invite";

/** 统一邀请码格式：去空格、转大写 */
export function normalizeInviteCode(code: string | null | undefined): string {
  return (code ?? "").trim().toUpperCase();
}
