/**
 * 邮箱验证码登录成功后，浏览器跳到这里：/auth/complete
 * （验证码在浏览器里验证，登录 cookie 已经写好了），然后决定去首页还是 onboarding。
 */
import { NextResponse, type NextRequest } from "next/server";
import { redirectAfterLogin } from "@/lib/post-login";
import { createClient } from "@/lib/supabase/server";

export async function GET(request: NextRequest) {
  const { origin } = new URL(request.url);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.redirect(`${origin}/login?error=auth`);
  return redirectAfterLogin(supabase, user.id, origin);
}
