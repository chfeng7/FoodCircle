/**
 * 浏览器端 Supabase 客户端。
 * 用在带 "use client" 的组件里，例如：上传照片、实时交互。
 *
 *   const supabase = createClient();
 *   const { data } = await supabase.from("restaurants").select("*");
 *
 * 登录状态保存在 cookie 中，和服务端共享。
 */
import { createBrowserClient } from "@supabase/ssr";
import { env } from "@/lib/env";

export function createClient() {
  return createBrowserClient(env.supabaseUrl, env.supabaseKey);
}
