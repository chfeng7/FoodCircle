"use server";

/**
 * 餐厅相关的服务端操作：
 *   addRestaurant  选中搜索结果后调用：已有就直接用（按"地图来源 + 地点 id"去重），没有就新建
 *   checkIn        记录自己的一餐
 *   toggleWishlist 加入 / 移出"想去"清单
 * 所有写入都以当前用户身份执行，数据库 RLS 负责最终的权限检查。
 */
import { iso1A2Code } from "@rapideditor/country-coder";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { DISCOVERY_REGIONS, inDiscoveryRegion } from "@/lib/discovery-region";
import { PHOTO_BUCKET } from "@/lib/review";
import type { AmapPoiInput, ManualPlaceInput, PlacePick } from "@/lib/place-pick";
import { fetchPlaceDetails, isPlaceId } from "@/lib/places";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type ServerClient = Awaited<ReturnType<typeof createClient>>;
type Provider = PlacePick["provider"];

/** 准备写进 restaurants 表的一家店（不含 created_by） */
type NewRestaurant = {
  place_provider: Provider;
  place_id: string;
  name: string;
  formatted_address: string | null;
  lat: number;
  lng: number;
  country_code: string;
  city_name: string | null;
  place_price_level: number | null;
  place_types: string[];
};

export type AddRestaurantResult =
  | { id: string; name: string }
  | { error: "notConfigured" | "notFound" | "unknown" | "needsUpdate" | "outsideRegion" };

export async function previewGooglePlace(placeId: string) {
  if (!isPlaceId(placeId)) return null;
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  try {
    const place = await fetchPlaceDetails(placeId);
    if (!inDiscoveryRegion(place.countryCode)) return null;
    return { lat: place.lat, lng: place.lng, city: place.cityName, country: place.countryCode };
  } catch { return null; }
}

export async function addRestaurant(pick: PlacePick): Promise<AddRestaurantResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "unknown" };

  // 1) 整理出这家店的资料（Google：服务器向 Google 核对；高德 / 手动添加：检查浏览器传来的资料）
  const prepared =
    pick?.provider === "google"
      ? await prepareGoogle(supabase, pick.placeId)
      : pick?.provider === "amap"
        ? prepareAmap(pick.poi)
        : pick?.provider === "manual"
          ? await prepareManual(supabase, pick.place)
          : ({ error: "notFound" } as const);
  if ("error" in prepared || "id" in prepared) return prepared; // 出错，或者这家店已经有人建过
  if (!inDiscoveryRegion(prepared.country_code)) return { error: "outsideRegion" };

  // 2) 已经有人建过这家店（同一地图来源 + 同一个 id）→ 直接用那条，不重复建
  const existing = await findPlace(supabase, prepared.place_provider, prepared.place_id);
  if (existing) return existing;

  // 3) 新建
  const { data, error } = await supabase
    .from("restaurants")
    .insert({ ...prepared, created_by: user.id })
    .select("id, name")
    .single();

  if (error) {
    // 23505 = 唯一约束冲突：恰好有朋友同时添加了同一家店 → 用他建的那条
    if (error.code === "23505") {
      const raced = await findPlace(supabase, prepared.place_provider, prepared.place_id);
      if (raced) return raced;
    }
    // 23514 = 违反检查规则：多半是还没运行允许"手动添加"的数据库更新（20261202000000_manual_places.sql）
    if (error.code === "23514" && prepared.place_provider === "manual") return { error: "needsUpdate" };
    console.error("[addRestaurant]", error.code, error.message);
    return { error: "unknown" };
  }

  revalidatePath("/");
  return data;
}

/** Google：先查重（省一次 Google 请求），再用服务器 key 向 Google 核对资料 */
async function prepareGoogle(
  supabase: ServerClient,
  placeId: string,
): Promise<NewRestaurant | AddRestaurantResult> {
  if (!isPlaceId(placeId)) return { error: "notFound" };
  const existing = await findPlace(supabase, "google", placeId);
  if (existing) return existing;

  try {
    const place = await fetchPlaceDetails(placeId);
    return {
      place_provider: "google",
      place_id: place.googlePlaceId, // Google 偶尔会返回新版 id，以它为准
      name: place.name,
      formatted_address: place.formattedAddress,
      lat: place.lat,
      lng: place.lng,
      country_code: place.countryCode,
      city_name: place.cityName,
      place_price_level: place.priceLevel,
      place_types: place.types,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    return { error: msg === "missing_server_key" ? "notConfigured" : "notFound" };
  }
}

/**
 * 高德：资料来自浏览器里的搜索结果。这里检查格式、长度、坐标范围，
 * 国家由坐标在服务器上算出来（不依赖高德返回的字段）。
 */
function prepareAmap(poi: AmapPoiInput | undefined): NewRestaurant | AddRestaurantResult {
  if (!poi || typeof poi !== "object") return { error: "notFound" };
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const id = str(poi.id, 64);
  const name = str(poi.name, 200);
  const { lat, lng } = poi;
  const validCoords =
    typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(id) || !name || !validCoords) return { error: "notFound" };

  // 由坐标判断国家 / 地区（离线数据，例如 温哥华 → CA，香港 → HK）
  const country = iso1A2Code([lng, lat], { level: "territory" });
  if (!country) return { error: "notFound" };

  return {
    place_provider: "amap",
    place_id: id,
    name,
    formatted_address: str(poi.address, 300) || null,
    lat,
    lng,
    country_code: country,
    city_name: str(poi.city, 80) || null,
    place_price_level: null,
    place_types: str(poi.type, 200).split(";").filter(Boolean).slice(0, 10),
  };
}

/**
 * 手动添加：店名、地址、位置都是成员自己填的 / 在高德地图上选的。
 * 附近 150 米内已经有同名的店（例如朋友之前加过）→ 直接用那一家，不重复建。
 */
async function prepareManual(
  supabase: ServerClient,
  place: ManualPlaceInput | undefined,
): Promise<NewRestaurant | AddRestaurantResult> {
  if (!place || typeof place !== "object") return { error: "notFound" };
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const name = str(place.name, 200);
  const { lat, lng } = place;
  const validCoords =
    typeof lat === "number" && typeof lng === "number" && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  if (!name || !validCoords) return { error: "notFound" };

  const country = iso1A2Code([lng, lat], { level: "territory" });
  if (!country) return { error: "notFound" };

  if (!inDiscoveryRegion(country)) return { error: "outsideRegion" };
  const existing = await findNearbySameName(supabase, name, lat, lng);
  if (existing) return existing;

  return {
    place_provider: "manual",
    place_id: crypto.randomUUID(),
    name,
    formatted_address: str(place.address, 300) || null,
    lat,
    lng,
    country_code: country,
    city_name: str(place.city, 80) || null,
    place_price_level: null,
    place_types: [],
  };
}

const NEARBY_METERS = 150;

/** 附近（约 150 米的方框内）有没有名字一样的店（忽略大小写和空格） */
async function findNearbySameName(supabase: ServerClient, name: string, lat: number, lng: number) {
  const dLat = NEARBY_METERS / 111_320; // 纬度 1 度约 111 公里
  const dLng = NEARBY_METERS / (111_320 * Math.max(Math.cos((lat * Math.PI) / 180), 0.01));
  const { data } = await supabase
    .from("restaurants")
    .select("id, name")
    .gte("lat", lat - dLat)
    .in("country_code", DISCOVERY_REGIONS)
    .lte("lat", lat + dLat)
    .gte("lng", lng - dLng)
    .lte("lng", lng + dLng)
    .limit(50);
  const key = sameNameKey(name);
  return (data ?? []).find((r) => sameNameKey(r.name) === key) ?? null;
}

function sameNameKey(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, "");
}

async function findPlace(supabase: ServerClient, provider: Provider, placeId: string) {
  const { data } = await supabase
    .from("restaurants")
    .select("id, name")
    .eq("place_provider", provider)
    .in("country_code", DISCOVERY_REGIONS)
    .eq("place_id", placeId)
    .maybeSingle();
  return data;
}

export type CheckInState = { error?: "invalid" | "unknown" } | undefined;

export async function removeOwnRestaurant(restaurantId: string): Promise<"shared" | "unavailable" | "failed" | "removed"> {
  if (!UUID.test(restaurantId)) return "unavailable";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("remove_own_restaurant", { p_restaurant: restaurantId });
  if (error) {
    console.error("[removeOwnRestaurant]", error.code);
    return "failed";
  }
  if (data?.status !== "removed") return data?.status === "shared" ? "shared" : "unavailable";
  if (data.photoPaths?.length) {
    const result = await supabase.storage.from(PHOTO_BUCKET).remove(data.photoPaths);
    if (result.error) console.error("[removeOwnRestaurant] photo cleanup", result.error.message);
  }
  revalidatePath("/", "layout");
  return "removed";
}

/**
 * 打卡表单提交：餐厅和日期。已启用自助加入的餐桌可由好友自行加入。
 * 成功后跳到餐厅页。
 */
export async function checkIn(_prev: CheckInState, formData: FormData): Promise<CheckInState> {
  const restaurantId = String(formData.get("restaurant_id") ?? "");
  const visitedOn = String(formData.get("visited_on") ?? "");

  if (!UUID.test(restaurantId) || !isReasonableDate(visitedOn)) return { error: "invalid" };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "unknown" };

  // 建一餐（数据库触发器会自动把你加为同桌）
  const { data: visit, error } = await supabase
    .from("visits")
    .insert({
      restaurant_id: restaurantId, created_by: user.id, visited_on: visitedOn,
      ...(formData.get("allow_friend_join") === "1" ? { allow_friend_join: true } : {}),
    })
    .select("id")
    .single();
  if (error || !visit) {
    console.error("[checkIn] visit", error?.code, error?.message);
    return { error: "unknown" };
  }

  // 打过卡的店，自动从"想去"清单移除
  await supabase.from("wishlists").delete().eq("user_id", user.id).eq("restaurant_id", restaurantId);

  revalidatePath("/");
  revalidatePath("/wishlist");
  revalidatePath("/u/[id]", "page");
  redirect(`/r/${restaurantId}?checkedIn=1&visit=${visit.id}`);
}

export async function joinMeal(_prev: CheckInState, formData: FormData): Promise<CheckInState> {
  const restaurantId = String(formData.get("restaurant_id") ?? "");
  const visitId = String(formData.get("visit_id") ?? "");
  if (!UUID.test(restaurantId) || !UUID.test(visitId)) return { error: "unknown" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("join_meal", { p_restaurant: restaurantId, p_visit: visitId });
  if (error || data !== true) return { error: "unknown" };
  revalidatePath("/wishlist");
  revalidatePath("/u/[id]", "page");
  revalidatePath(`/r/${restaurantId}`);
  redirect(`/r/${restaurantId}?checkedIn=1&visit=${visitId}`);
}

/** 加入或移出"想去"清单，返回操作后的状态 */
export async function toggleWishlist(restaurantId: string, want: boolean): Promise<boolean> {
  if (!UUID.test(restaurantId)) return !want;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return !want;

  const { error } = want
    ? await supabase
        .from("wishlists")
        .upsert({ user_id: user.id, restaurant_id: restaurantId }, { ignoreDuplicates: true })
    : await supabase.from("wishlists").delete().eq("user_id", user.id).eq("restaurant_id", restaurantId);
  if (error) {
    console.error("[toggleWishlist]", error.code, error.message);
    return !want;
  }
  revalidatePath(`/r/${restaurantId}`);
  revalidatePath("/wishlist");
  return want;
}

/** 日期格式 YYYY-MM-DD，2000 年以后、且不晚于明天（考虑时区差；可以补记以前去过的） */
function isReasonableDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const t = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(t)) return false;
  return t >= Date.parse("2000-01-01T00:00:00Z") && t <= Date.now() + 24 * 60 * 60 * 1000;
}
