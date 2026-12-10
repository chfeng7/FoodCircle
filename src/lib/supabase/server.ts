/**
 * 服务端 Supabase 客户端。
 * 用在 Server Components（默认的页面组件）、Server Actions、Route Handlers 中。
 *
 *   const supabase = await createClient();
 *   const { data: { user } } = await supabase.auth.getUser();
 *
 * 它会读取请求里的登录 cookie，以"当前用户"的身份查询数据库，
 * 所以数据库的 RLS 规则会自动生效。
 */
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { env } from "@/lib/env";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(env.supabaseUrl, env.supabaseKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // 在 Server Component 里不能写 cookie，会走到这里。
          // 没关系：登录状态的刷新由 proxy（中间件）负责。
        }
      },
    },
  });
}
