"use client";

/**
 * 高德地图 JS API 2.0 的加载和（我们用到的那部分）类型。
 * 文档：https://lbs.amap.com/api/javascript-api-v2/summary
 *
 * 注意：
 *   - 高德在海外显示地图、搜索海外的店，需要先在高德后台提交工单开通"世界地图"权限
 *     （步骤见 docs/SETUP_AMAP.md）。没开通时只能显示 / 搜索中国境内。
 *   - 坐标：中国境内是 GCJ-02（"火星坐标"），境外是 WGS-84（和 GPS、Google 一致）。
 */

export type AmapLngLat = { lng: number; lat: number; getLng?: () => number; getLat?: () => number };

/** 高德 POI（地点）搜索结果里我们用到的字段 */
export type AmapRawPoi = {
  id: string;
  name: string;
  address?: unknown; // 通常是字符串；没有地址时可能是空数组
  location?: AmapLngLat | string | null;
  type?: string; // 如 "餐饮服务;中餐厅;火锅店"
  distance?: number;
  pname?: string; // 省 / 州
  cityname?: string;
  adname?: string; // 区
};

export type AmapSearchCallback = (
  status: "complete" | "error" | "no_data",
  result: { poiList?: { pois?: AmapRawPoi[] } } | string,
) => void;

export interface AmapPlaceSearch {
  search(keyword: string, cb: AmapSearchCallback): void;
  searchNearBy(keyword: string, center: [number, number], radius: number, cb: AmapSearchCallback): void;
}

export interface AmapMarker {
  on(event: "click", handler: () => void): void;
  setContent(content: string | HTMLElement): void;
  setzIndex(z: number): void;
}

export interface AmapMap {
  /** click = 点地图；moveend = 拖动 / 缩放停下来；complete = 第一次画完 */
  on(event: "moveend" | "complete", handler: () => void): void;
  on(event: "click", handler: (event: { lnglat: AmapLngLat }) => void): void;
  on(event: "hotspotclick", handler: (event: { id: string; name: string; lnglat: AmapLngLat }) => void): void;
  add(overlays: AmapMarker | AmapMarker[]): void;
  remove(overlays: AmapMarker | AmapMarker[]): void;
  setZoomAndCenter(zoom: number, center: [number, number]): void;
  setFitView(overlays?: AmapMarker[], immediately?: boolean, avoid?: number[]): void;
  getCenter(): { getLng(): number; getLat(): number };
  getZoom(): number;
  destroy(): void;
}

/** 输入提示（边打字边出候选，和高德 App 的搜索框一样；比关键字搜索更能容忍不完整的店名） */
export type AmapTip = {
  id?: unknown; // POI 的 id；不是具体地点（比如只是一个关键词）时为空
  name?: unknown;
  district?: unknown; // 如 "北京市朝阳区"
  address?: unknown;
  location?: unknown; // LngLat；不是具体地点时为空字符串
};
export type AmapTipCallback = (status: "complete" | "error" | "no_data", result: { tips?: AmapTip[] } | string) => void;
export interface AmapAutoComplete {
  search(keyword: string, cb: AmapTipCallback): void;
}

/** 地址 ⇄ 坐标 */
export type AmapAddressComponent = { province?: unknown; city?: unknown; district?: unknown };
export type AmapRegeocodeCallback = (
  status: "complete" | "error" | "no_data",
  result: { regeocode?: { formattedAddress?: unknown; addressComponent?: AmapAddressComponent } } | string,
) => void;
export type AmapGeocodeCallback = (
  status: "complete" | "error" | "no_data",
  result: { geocodes?: { location?: unknown }[] } | string,
) => void;
export interface AmapGeocoder {
  /** 坐标 → 地址（逆地理编码） */
  getAddress(location: [number, number], cb: AmapRegeocodeCallback): void;
  /** 地址 → 坐标 */
  getLocation(address: string, cb: AmapGeocodeCallback): void;
}

/** 加载完成后的全局 AMap 对象（只声明用到的部分） */
export interface AmapNamespace {
  Map: new (container: HTMLElement, options: Record<string, unknown>) => AmapMap;
  Marker: new (options: Record<string, unknown>) => AmapMarker;
  PlaceSearch: new (options: Record<string, unknown>) => AmapPlaceSearch;
  AutoComplete: new (options: Record<string, unknown>) => AmapAutoComplete;
  Geocoder: new (options: Record<string, unknown>) => AmapGeocoder;
}

let loading: Promise<AmapNamespace> | null = null;

/** 加载高德 JS API（整个页面只加载一次） */
export function loadAmap(key: string): Promise<AmapNamespace> {
  if (typeof window === "undefined") return Promise.reject(new Error("browser_only"));
  if (!loading) {
    // 高德要求先指定同源代理，再加载脚本。
    (window as unknown as { _AMapSecurityConfig: unknown })._AMapSecurityConfig = {
      serviceHost: `${window.location.origin}/_AMapService`,
    };
    loading = import("@amap/amap-jsapi-loader")
      .then((mod) => {
        const m = mod as unknown as { load?: typeof mod.load; default?: { load: typeof mod.load } };
        const load = m.load ?? m.default?.load;
        if (!load) throw new Error("amap_loader_missing");
        return load({
          key,
          version: "2.0",
          plugins: ["AMap.PlaceSearch", "AMap.AutoComplete", "AMap.Geocoder", "AMap.Scale"],
        });
      })
      .then((AMap) => AMap as AmapNamespace)
      .catch((err) => {
        loading = null; // 失败了允许下次重试
        throw err;
      });
  }
  return loading;
}

/** 高德的坐标可能是 LngLat 对象，也可能是 "lng,lat" 字符串 → 统一成数字 */
export function amapLocation(loc: AmapRawPoi["location"]): { lng: number; lat: number } | null {
  if (!loc) return null;
  if (typeof loc === "string") {
    const [lng, lat] = loc.split(",").map(Number);
    return Number.isFinite(lng) && Number.isFinite(lat) ? { lng, lat } : null;
  }
  const lng = typeof loc.lng === "number" ? loc.lng : loc.getLng?.();
  const lat = typeof loc.lat === "number" ? loc.lat : loc.getLat?.();
  return typeof lng === "number" && typeof lat === "number" ? { lng, lat } : null;
}

/** 高德字段没有值时有时是空数组，统一成字符串 */
export function amapText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 地址里的城市：直辖市的 city 是空的，这时用省份（如"北京市"） */
export function amapCity(component: AmapAddressComponent | undefined): string {
  return amapText(component?.city) || amapText(component?.province);
}

/**
 * 从"省 + 市 + 区"里取出城市名（输入提示的结果没有单独的城市字段）：
 *   "广东省深圳市南山区" → "深圳市"；"北京市朝阳区" → "北京市"；取不出来就原样返回
 */
export function cityFromDistrict(district: string): string {
  const m = district.match(/^(?:.+?省|.+?自治区)?(.+?(?:市|自治州|地区|盟))/);
  return m ? m[1] : district;
}
