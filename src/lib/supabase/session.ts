/**
 * 每个请求到达页面之前运行（由 src/proxy.ts 调用）：
 * 1. 刷新 Supabase 登录令牌，并把新的 cookie 写回浏览器
 *    （否则用户登录一段时间后会"莫名其妙被登出"）。
 * 2. 没登录的人访问受保护页面时，跳转到登录页。
 *
 * "是不是成员（有没有资料）"的检查放在页面里（requireMember），
 * 因为那需要查数据库，不适合每个请求都做。
 */
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseEnv } from "@/lib/env";

/** 不需要登录就能访问的路径 */
const PUBLIC_PATHS = ["/login", "/invite/", "/auth/"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p));
}

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  // 还没配置 Supabase 时直接放行，方便第一次启动项目
  if (!hasSupabaseEnv()) return response;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // 重要：这一行会触发令牌刷新。不要删除，也不要在它之前插入其他逻辑。
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return redirectWithCookies(url, response);
  }

  return response;
}

/** 跳转时把刚刷新的登录 cookie 一起带上 */
function redirectWithCookies(url: URL, from: NextResponse) {
  const redirect = NextResponse.redirect(url);
  from.cookies.getAll().forEach((c) => redirect.cookies.set(c));
  return redirect;
}
