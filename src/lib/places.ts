/**
 * 服务器端：向 Google 查询某个地点的权威资料（店名、地址、坐标、城市、国家、价位）。
 * 只能在服务器代码里 import（用到服务器 key，绝不能进浏览器）。
 *
 * 使用 Places API (New) 的 Place Details：
 *   GET https://places.googleapis.com/v1/places/{placeId}
 *   只请求需要的字段（FieldMask），字段越少越便宜。
 */
import { mapsEnv } from "@/lib/env";

export type PlaceDetails = {
  googlePlaceId: string;
  name: string;
  formattedAddress: string | null;
  lat: number;
  lng: number;
  countryCode: string;
  cityName: string | null;
  priceLevel: number | null; // 0 免费 … 4 很贵
  types: string[];
};

type AddressComponent = { longText?: string; shortText?: string; types?: string[] };

const FIELD_MASK = [
  "id",
  "displayName",
  "formattedAddress",
  "location",
  "addressComponents",
  "types",
  "priceLevel",
].join(",");

const PRICE_LEVELS: Record<string, number> = {
  PRICE_LEVEL_FREE: 0,
  PRICE_LEVEL_INEXPENSIVE: 1,
  PRICE_LEVEL_MODERATE: 2,
  PRICE_LEVEL_EXPENSIVE: 3,
  PRICE_LEVEL_VERY_EXPENSIVE: 4,
};

// 城市名优先取 locality（城市），没有时依次退而求其次
const CITY_TYPES = [
  "locality",
  "postal_town",
  "administrative_area_level_3",
  "sublocality_level_1",
  "administrative_area_level_2",
];

/** Google 的 place id 只包含字母、数字、- 和 _ */
export function isPlaceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{10,300}$/.test(value);
}

export async function fetchPlaceDetails(placeId: string): Promise<PlaceDetails> {
  const key = mapsEnv.serverKey;
  if (!key) throw new Error("missing_server_key");
  if (!isPlaceId(placeId)) throw new Error("invalid_place_id");

  // 店名和地址统一存英文（本地通用名称），中英文用户看到的都一样
  const res = await fetch(
    `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=en`,
    {
      headers: { "X-Goog-Api-Key": key, "X-Goog-FieldMask": FIELD_MASK },
      cache: "no-store",
    },
  );
  if (!res.ok) {
    // 只记录状态码和 Google 的错误说明，不记录 key
    console.error("[fetchPlaceDetails]", res.status, (await res.text()).slice(0, 300));
    throw new Error("google_error");
  }

  const p = (await res.json()) as {
    id: string;
    displayName?: { text?: string };
    formattedAddress?: string;
    location?: { latitude: number; longitude: number };
    addressComponents?: AddressComponent[];
    types?: string[];
    priceLevel?: string;
  };

  const components = p.addressComponents ?? [];
  const find = (type: string) => components.find((c) => c.types?.includes(type));
  const country = find("country")?.shortText?.toUpperCase();
  const city = CITY_TYPES.map(find).find(Boolean)?.longText ?? null;

  if (!p.location || !country || !p.displayName?.text) throw new Error("incomplete_place");

  return {
    googlePlaceId: p.id,
    name: p.displayName.text.slice(0, 200),
    formattedAddress: p.formattedAddress ?? null,
    lat: p.location.latitude,
    lng: p.location.longitude,
    countryCode: country,
    cityName: city,
    priceLevel: p.priceLevel ? (PRICE_LEVELS[p.priceLevel] ?? null) : null,
    types: p.types ?? [],
  };
}

/**
 * "在地图 App 中打开"的链接（都不需要 key）：
 *   Google 来源的店：用 place id 精确打开
 *   其他来源：用坐标打开（海外坐标和 Google 一致；中国境内的高德坐标在 Google 上会有几百米偏差）
 */
export function googleMapsUrl(r: { place_provider: string; place_id: string; name: string; lat: number; lng: number }) {
  if (r.place_provider === "google") {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.name)}&query_place_id=${encodeURIComponent(r.place_id)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${r.lat},${r.lng}`;
}

/** 在高德地图（网页或 App）里打开这个位置 */
export function amapUrl(r: { name: string; lat: number; lng: number }) {
  return `https://uri.amap.com/marker?position=${r.lng},${r.lat}&name=${encodeURIComponent(r.name)}&src=foodcircle&callnative=1`;
}
