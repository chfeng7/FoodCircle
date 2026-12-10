"use client";

/**
 * 两家地图都启用时，决定这一处（首页地图 / 搜店）用哪家：
 *   1. 你在这台设备上手动选过 → 照旧（记在浏览器 localStorage 里）
 *   2. 没选过 → 手机时区在中国大陆就用高德，否则用默认的那家（NEXT_PUBLIC_MAP_PROVIDER）
 *   3. 正在用 Google 但它加载不出来（在中国大陆不翻墙打不开）→ 自动换成高德，
 *      并在这次浏览期间记住，不用每个页面都再等一次
 * 只启用了一家时，就用那一家。
 */
import { useEffect, useState } from "react";
import type { MapProvider } from "@/lib/env";
import { useGoogleStatus, useMapsConfig } from "./MapsProvider";

const CHINA_TIME_ZONES = new Set([
  "Asia/Shanghai",
  "Asia/Chongqing",
  "Asia/Chungking",
  "Asia/Harbin",
  "Asia/Urumqi",
  "Asia/Kashgar",
  "PRC",
]);
const GOOGLE_BLOCKED_KEY = "foodcircle.googleBlocked"; // 这次浏览期间 Google 打不开

/** 手机 / 电脑的时区是不是中国大陆（香港、澳门、台湾不算：那里 Google 能用） */
export function inMainlandChinaTimeZone() {
  try {
    return CHINA_TIME_ZONES.has(Intl.DateTimeFormat().resolvedOptions().timeZone);
  } catch {
    return false;
  }
}

export function useProviderChoice(storageKey: string) {
  const { primary, google, amap } = useMapsConfig();
  const both = google && amap;
  const only: MapProvider | null = google && !amap ? "google" : amap && !google ? "amap" : null;

  // null = 还在决定（页面刚打开时先不画地图，免得白白加载一次 Google 地图）
  const [choice, setChoice] = useState<MapProvider | null>(only);
  const [autoSwitched, setAutoSwitched] = useState(false);
  const googleStatus = useGoogleStatus();

  useEffect(() => {
    if (!both) return;
    const saved = readStorage("local", storageKey);
    const blocked = readStorage("session", GOOGLE_BLOCKED_KEY) === "1";
    if (blocked && saved !== "amap") setAutoSwitched(true);
    setChoice(
      blocked ? "amap" : saved === "google" || saved === "amap" ? saved : inMainlandChinaTimeZone() ? "amap" : primary,
    );
  }, [both, primary, storageKey]);

  // 正在用 Google 但加载失败 → 换成高德
  useEffect(() => {
    if (both && choice === "google" && googleStatus === "failed") {
      setChoice("amap");
      setAutoSwitched(true);
      writeStorage("session", GOOGLE_BLOCKED_KEY, "1");
    }
  }, [both, choice, googleStatus]);

  function choose(provider: MapProvider) {
    setChoice(provider);
    setAutoSwitched(false);
    writeStorage("local", storageKey, provider);
    // 手动选 Google = 再给它一次机会（例如开了 VPN）
    if (provider === "google") writeStorage("session", GOOGLE_BLOCKED_KEY, "");
  }

  return { choice, both, choose, autoSwitched };
}

// 浏览器的隐私模式下 localStorage 可能不能用（连访问都会报错）：读写失败就当没存过
function storageOf(kind: "local" | "session") {
  return kind === "local" ? window.localStorage : window.sessionStorage;
}
function readStorage(kind: "local" | "session", key: string) {
  try {
    return storageOf(kind).getItem(key);
  } catch {
    return null;
  }
}
function writeStorage(kind: "local" | "session", key: string, value: string) {
  try {
    storageOf(kind).setItem(key, value);
  } catch {}
}
