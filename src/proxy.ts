/**
 * Next.js 的 "proxy"（以前叫 middleware）：每个页面请求都会先经过这里。
 * 目前只负责刷新 Supabase 登录状态。
 */
import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/session";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  // 跳过静态文件和图片，只处理页面和接口请求
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
