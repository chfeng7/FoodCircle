/**
 * 读取当前用户的好友列表（服务器端）。
 * friendships 表每对好友只存一行（user_a < user_b），所以要两边都查。
 */
import type { createClient } from "@/lib/supabase/server";
import type { Friend } from "@/lib/types";

type ServerClient = Awaited<ReturnType<typeof createClient>>;

export async function getFriends(supabase: ServerClient, userId: string): Promise<Friend[]> {
  // RLS 只返回自己参与的好友关系
  const { data: rows } = await supabase
    .from("friendships")
    .select("user_a, user_b")
    .eq("status", "accepted");

  const ids = (rows ?? []).map((r) => (r.user_a === userId ? r.user_b : r.user_a));
  if (ids.length === 0) return [];

  const { data: friends } = await supabase
    .from("profiles")
    .select("id, nickname, avatar_url")
    .in("id", ids)
    .order("nickname");
  return (friends ?? []) as Friend[];
}
