/**
 * 数据库里几张表在前端用到的 TypeScript 类型。
 * （以后可以用 Supabase CLI 自动生成完整类型：
 *   npx supabase gen types typescript --project-id <ref> > src/lib/database.types.ts）
 */

export type ReviewVisibility = "friends" | "friends_of_friends" | "all_members";

export type Profile = {
  id: string;
  nickname: string;
  avatar_url: string | null;
  home_city_name: string | null;
  home_city_place_id: string | null;
  home_country_code: string | null;
  locale: "zh" | "en";
  default_review_visibility: ReviewVisibility;
  invited_by: string | null;
  created_at: string;
};

/** 好友（只取显示需要的字段） */
export type Friend = {
  id: string;
  nickname: string;
  avatar_url: string | null;
};

/** 地图图钉：来自数据库视图 restaurant_pins（只统计你有权看到的评价） */
export type RestaurantPin = {
  id: string;
  place_provider: "google" | "amap" | "manual"; // 店来自哪家地图；manual = 成员手动添加
  place_id: string; // 该地图里的地点 id
  name: string;
  formatted_address: string | null;
  lat: number;
  lng: number;
  country_code: string;
  city_name: string | null;
  review_count: number;
  avg_score: number | null; // 0–10；没人评价或盲评中为 null
  meal_stars?: number | null;
  must_eat_count: number;
  avoid_count: number;
  return_pct: number | null;
  typical_price_tier: number | null;
  last_reviewed_at: string | null;
  is_blind: boolean; // 你去过但还没评价 → 别人的分数对你隐藏
  reviewed_by_me: boolean;
};

export type Restaurant = {
  id: string;
  place_provider: "google" | "amap" | "manual";
  place_id: string;
  name: string;
  formatted_address: string | null;
  lat: number;
  lng: number;
  country_code: string;
  city_name: string | null;
  place_price_level: number | null;
  created_by: string | null;
  created_at: string;
};

export type Invitation = {
  id: string;
  code: string;
  max_uses: number;
  used_count: number;
  expires_at: string | null;
  revoked_at: string | null;
  note: string | null;
  created_at: string;
};
