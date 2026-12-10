/**
 * Google 登录完成后会跳回这里：/auth/callback?code=xxx
 * 用 code 换取登录会话（写入 cookie），然后决定去首页还是 onboarding。
 */
import { NextResponse, type NextRequest } from "next/server";
import { redirectAfterLogin } from "@/lib/post-login";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");

  if (code) {
    const supabase = await createClient();
    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error && data.user) {
      return redirectAfterLogin(supabase, data.user.id, origin);
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth`);
}
