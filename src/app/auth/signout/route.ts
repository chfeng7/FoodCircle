/**
 * 退出登录：设置页里的"退出"按钮会 POST 到这里。
 * 用 POST 而不是普通链接，是为了防止别的网站用一个图片链接就让你被登出。
 */
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  // 303：告诉浏览器用 GET 打开登录页
  return NextResponse.redirect(new URL("/login", request.url), { status: 303 });
}
