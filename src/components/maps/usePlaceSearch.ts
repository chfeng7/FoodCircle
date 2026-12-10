"use client";

/**
 * 地点搜索：输入文字 → 返回候选地点列表。高德和 Google 各一个版本，返回的格式相同。
 *
 * - 输入停顿一会儿才请求，避免每敲一个字就请求一次（省钱）。
 * - near：传入坐标时，优先 / 只搜附近的店（并显示距离）。
 *
 * 注意：React 规定 hook 不能放在 if 里调用，所以页面要按地图来源渲染不同的组件，
 * 各自调用对应的 hook（见 AddRestaurant.tsx 和 CityPicker.tsx）。
 */
import { useMapsLibrary } from "@vis.gl/react-google-maps";
import { useEffect, useRef, useState } from "react";
import { distanceMeters, type LngLat, NEARBY_RADIUS_METERS } from "@/lib/coords";
import { DISCOVERY_REGIONS, inDiscoveryRegion } from "@/lib/discovery-region";
import type { PlaceSearchResult } from "@/lib/place-pick";
import {
  type AmapNamespace,
  type AmapRawPoi,
  type AmapSearchCallback,
  type AmapTip,
  amapLocation,
  amapText,
  cityFromDistrict,
} from "./amap";
import { useAmap, useMapsLanguage } from "./MapsProvider";

type Near = { lat: number; lng: number } | null | undefined;

export type PlaceSearchState = {
  query: string;
  setQuery: (q: string) => void;
  results: PlaceSearchResult[];
  loading: boolean;
  ready: boolean;
  reset: () => void;
};

// ---------------------------------------------------------------------
// Google Places 自动补全
// ---------------------------------------------------------------------
export function useGooglePlaceSearch(options: {
  /** 只搜某类地点，例如 ["(cities)"] 只搜城市；不传 = 不限 */
  types?: string[];
  chinaOnly?: boolean;
  query?: string;
  near?: Near;
  /** 一开始就填好的搜索词（例如从高德切换过来时，带上刚才输入的店名） */
  initialQuery?: string;
}): PlaceSearchState {
  const places = useMapsLibrary("places");
  const language = useMapsLanguage();
  const [inputText, setQuery] = useState(options.initialQuery ?? "");
  const query = options.query ?? inputText;
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  // "会话 token"把一次搜索里的多次请求算作一次计费会话；选中结果后换新 token
  const tokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);
  const requestId = useRef(0);

  const typesKey = options.types?.join(",") ?? "";
  const chinaOnly = options.chinaOnly ?? false;
  const lat = options.near?.lat;
  const lng = options.near?.lng;

  useEffect(() => {
    const input = query.trim();
    if (!places || input.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const id = ++requestId.current;
    const timer = setTimeout(async () => {
      tokenRef.current ??= new places.AutocompleteSessionToken();
      const near = lat != null && lng != null ? { lat, lng } : undefined;
      try {
        const { suggestions } = await places.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input,
          language,
          ...(chinaOnly ? { includedRegionCodes: DISCOVERY_REGIONS } : {}),
          sessionToken: tokenRef.current,
          ...(typesKey ? { includedPrimaryTypes: typesKey.split(",") } : {}),
          ...(near ? { origin: near, locationBias: { center: near, radius: NEARBY_RADIUS_METERS } } : {}),
        });
        if (id !== requestId.current) return; // 已经有更新的输入，丢弃旧结果
        setResults(
          suggestions.flatMap((s) => {
            const p = s.placePrediction;
            if (!p || (near && (p.distanceMeters == null || p.distanceMeters > NEARBY_RADIUS_METERS))) return [];
            return [
              {
                key: p.placeId,
                main: p.mainText?.text ?? p.text.text,
                secondary: p.secondaryText?.text ?? "",
                distanceMeters: p.distanceMeters ?? null,
                pick: { provider: "google" as const, placeId: p.placeId },
              },
            ];
          }).sort((a, b) => (a.distanceMeters ?? 0) - (b.distanceMeters ?? 0)),
        );
      } catch (err) {
        console.error("[useGooglePlaceSearch]", err);
        if (id === requestId.current) setResults([]);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); requestId.current++; };
  }, [query, places, language, typesKey, lat, lng, chinaOnly]);

  function reset() {
    tokenRef.current = null;
    setQuery("");
    setResults([]);
  }

  return { query, setQuery, results, loading, ready: Boolean(places), reset };
}

// ---------------------------------------------------------------------
// 高德搜索：同时用两种方式搜，合并去重，尽量把店找全
//   1. 关键字搜索（PlaceSearch）：有位置时搜附近 30 公里，没位置时全国搜
//   2. 输入提示（AutoComplete）：和高德 App 搜索框的候选一样，店名打不全、有错字也常能找到
//   没开通世界地图权限时，海外的店只能搜到一部分；海外的店要用当地名称搜（例如 "Haidilao"）
//   还是搜不到的店，可以在打卡页"手动添加"
// ---------------------------------------------------------------------
export function useAmapPlaceSearch(options: { near?: Near; initialQuery?: string; query?: string }): PlaceSearchState {
  const { AMap } = useAmap();
  const [inputText, setQuery] = useState(options.initialQuery ?? "");
  const query = options.query ?? inputText;
  const [results, setResults] = useState<PlaceSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const requestId = useRef(0);

  const lat = options.near?.lat;
  const lng = options.near?.lng;

  useEffect(() => {
    const input = query.trim();
    if (!AMap || input.length < 2) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const id = ++requestId.current;
    const timer = setTimeout(async () => {
      // 手机定位是 WGS-84，高德在国内用 GCJ-02：先换算，搜附近和算距离才准
      try {
        const { iso1A2Code } = await import("@rapideditor/country-coder");
        const domestic = (lng: number, lat: number) => inDiscoveryRegion(iso1A2Code([lng, lat], { level: "territory" }));
        // The caller supplies Amap coordinates for both GPS and map-center searches.
        const center = lat != null && lng != null ? { lng, lat } : null;
        const [pois, tips] = await Promise.all([searchPois(AMap, input, center), center ? [] : searchTips(AMap, input)]);
        if (id === requestId.current) setResults(mergeResults(pois, tips, center).filter(({ pick }) =>
          pick.provider === "amap" && domestic(pick.poi.lng, pick.poi.lat)));
      } catch {
        if (id === requestId.current) setResults([]);
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    }, 300);
    return () => { clearTimeout(timer); requestId.current++; };
  }, [query, AMap, lat, lng]);

  function reset() {
    setQuery("");
    setResults([]);
  }

  return { query, setQuery, results, loading, ready: Boolean(AMap), reset };
}

/** 关键字搜索（有位置时搜附近） */
function searchPois(AMap: AmapNamespace, input: string, center: LngLat | null): Promise<PlaceSearchResult[]> {
  return new Promise((resolve) => {
    const search = new AMap.PlaceSearch({ pageSize: 20, pageIndex: 1, extensions: "base", ...(center && { sortrule: "distance" }) });
    const done: AmapSearchCallback = (status, result) => {
      if (status !== "complete" || typeof result === "string") {
        if (status === "error") console.error("[useAmapPlaceSearch] search", result);
        return resolve([]);
      }
      resolve((result.poiList?.pois ?? []).flatMap(toResult));
    };
    if (center) search.searchNearBy(input, [center.lng, center.lat], NEARBY_RADIUS_METERS, done);
    else search.search(input, done);
  });
}

/** 输入提示：只要具体的地点（有 id 和坐标的） */
function searchTips(AMap: AmapNamespace, input: string): Promise<PlaceSearchResult[]> {
  return new Promise((resolve) => {
    const autoComplete = new AMap.AutoComplete({ city: "全国", citylimit: false, datatype: "poi" });
    autoComplete.search(input, (status, result) => {
      if (status !== "complete" || typeof result === "string") {
        if (status === "error") console.error("[useAmapPlaceSearch] tips", result);
        return resolve([]);
      }
      resolve((result.tips ?? []).flatMap(tipToResult));
    });
  });
}

/** 合并两种结果：同一家店只留一条（关键字搜索的资料更全，放前面）；有位置时给输入提示的结果补上距离 */
function mergeResults(pois: PlaceSearchResult[], tips: PlaceSearchResult[], center: LngLat | null) {
  const seen = new Set<string>();
  const merged: PlaceSearchResult[] = [];
  for (const r of [...pois, ...tips]) {
    if (seen.has(r.key)) continue;
    seen.add(r.key);
    if (center && r.pick.provider === "amap") {
      const distance = distanceMeters(center, r.pick.poi);
      if (distance <= NEARBY_RADIUS_METERS) merged.push({ ...r, distanceMeters: Math.round(distance) });
    } else {
      merged.push(r);
    }
  }
  if (center) merged.sort((a, b) => a.distanceMeters! - b.distanceMeters!);
  return merged.slice(0, 20);
}

function tipToResult(tip: AmapTip): PlaceSearchResult[] {
  const id = amapText(tip.id);
  const name = amapText(tip.name);
  const loc = amapLocation(tip.location as AmapRawPoi["location"]);
  if (!id || !name || !loc) return [];
  const district = amapText(tip.district);
  const address = amapText(tip.address);
  return [
    {
      key: id,
      main: name,
      secondary: [address, district].filter(Boolean).join(" · "),
      distanceMeters: null,
      pick: {
        provider: "amap",
        poi: { id, name, address, lng: loc.lng, lat: loc.lat, city: cityFromDistrict(district), type: "" },
      },
    },
  ];
}

function toResult(poi: AmapRawPoi): PlaceSearchResult[] {
  const loc = amapLocation(poi.location);
  if (!poi.id || !poi.name || !loc) return [];
  const address = amapText(poi.address);
  const city = amapText(poi.cityname) || amapText(poi.adname) || amapText(poi.pname);
  return [
    {
      key: poi.id,
      main: poi.name,
      secondary: [address, city].filter(Boolean).join(" · "),
      distanceMeters: typeof poi.distance === "number" ? poi.distance : null,
      pick: {
        provider: "amap",
        poi: { id: poi.id, name: poi.name, address, lng: loc.lng, lat: loc.lat, city, type: amapText(poi.type) },
      },
    },
  ];
}
