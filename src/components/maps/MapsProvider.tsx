"use client";

/**
 * 在页面里准备好地图服务（Google、高德，填了哪家的 key 就启用哪家；两家可以同时启用）。
 *   - Google：页面打开就开始加载脚本（加载脚本本身不计费）
 *   - 高德：等页面上真的用到高德（地图或搜索）时才加载，用不到就不加载
 * 没配置任何 key 时 useMapsConfig().enabled 为 false，页面据此显示"还没配置地图"的提示，
 * 或退回普通输入框。
 */
import { APILoadingStatus, APIProvider, useApiLoadingStatus } from "@vis.gl/react-google-maps";
import { useLocale } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { MapProvider } from "@/lib/env";
import { type AmapNamespace, loadAmap } from "./amap";

type MapsConfig = {
  primary: MapProvider; // 两家都启用时默认用哪家
  google: boolean; // 已配置 Google
  amap: boolean; // 已配置高德
  amapWorldMap: boolean; // 高德 Key 已开通"世界地图"（海外底图）
  enabled: boolean; // 至少配置了一家
  mapId: string; // Google 地图样式 ID
};

type AmapState = { AMap: AmapNamespace | null; failed: boolean; request: () => void };

const MapsConfigContext = createContext<MapsConfig>({
  primary: "google",
  google: false,
  amap: false,
  amapWorldMap: false,
  enabled: false,
  mapId: "DEMO_MAP_ID",
});
const AmapContext = createContext<AmapState>({ AMap: null, failed: false, request: () => {} });

export function useMapsConfig() {
  return useContext(MapsConfigContext);
}

/**
 * 高德：返回加载好的 AMap 对象（加载中为 null；failed = 加载失败，多半是 key 或安全密钥不对）。
 * 第一个调用它的组件出现时，才开始加载高德脚本。
 */
export function useAmap() {
  const { AMap, failed, request } = useContext(AmapContext);
  useEffect(() => request(), [request]);
  return { AMap, failed };
}

/**
 * Google 地图脚本的加载情况：
 *   ready = 可以用；loading = 还在加载；
 *   failed = 加载失败，或者 timeoutMs 内还没加载完（在中国大陆不翻墙时通常是一直卡住）
 */
export function useGoogleStatus(timeoutMs = 8000): "loading" | "ready" | "failed" {
  const status = useApiLoadingStatus();
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), timeoutMs);
    return () => clearTimeout(timer);
  }, [timeoutMs]);
  if (status === APILoadingStatus.LOADED) return "ready";
  if (status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE || timedOut) return "failed";
  return "loading";
}

/** Google 地图界面语言：跟随网站语言 */
export function useMapsLanguage() {
  return useLocale() === "zh" ? "zh-CN" : "en";
}

export function MapsProvider({
  primary,
  googleKey,
  googleMapId,
  amapKey,
  amapWorldMap,
  children,
}: {
  primary: MapProvider;
  googleKey: string;
  googleMapId: string;
  amapKey: string;
  amapWorldMap: boolean;
  children: React.ReactNode;
}) {
  const language = useMapsLanguage();
  const google = Boolean(googleKey);
  const amap = Boolean(amapKey);
  const config = useMemo(
    () => ({ primary, google, amap, amapWorldMap, enabled: google || amap, mapId: googleMapId }),
    [primary, google, amap, amapWorldMap, googleMapId],
  );

  let content = children;
  if (amap) {
    content = (
      <AmapLoader amapKey={amapKey}>
        {content}
      </AmapLoader>
    );
  }
  if (google) {
    content = (
      <APIProvider apiKey={googleKey} language={language} libraries={["places", "marker"]}>
        {content}
      </APIProvider>
    );
  }

  return <MapsConfigContext.Provider value={config}>{content}</MapsConfigContext.Provider>;
}

/** 按需加载高德：有组件调用 useAmap() 时才开始加载 */
function AmapLoader({
  amapKey,
  children,
}: {
  amapKey: string;
  children: React.ReactNode;
}) {
  const [wanted, setWanted] = useState(false);
  const [state, setState] = useState<{ AMap: AmapNamespace | null; failed: boolean }>({ AMap: null, failed: false });

  useEffect(() => {
    if (!wanted) return;
    let cancelled = false;
    loadAmap(amapKey)
      .then((AMap) => !cancelled && setState({ AMap, failed: false }))
      .catch((err) => {
        console.error("[AmapLoader]", err);
        if (!cancelled) setState({ AMap: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [wanted, amapKey]);

  const request = useCallback(() => setWanted(true), []);
  const value = useMemo(() => ({ ...state, request }), [state, request]);
  return <AmapContext.Provider value={value}>{children}</AmapContext.Provider>;
}
