import "server-only";
import { mapsEnv } from "./env";

/** 兼容旧版笔记本的 .env.local；两种名称都仅在服务器上读取。 */
export function amapSecurityCode() {
  return process.env.AMAP_SECURITY_CODE || process.env.NEXT_PUBLIC_AMAP_SECURITY_CODE || "";
}

/** 页面仅接收公开的地图配置，缺少配套密钥时关闭相应的高德入口。 */
export function mapsClientConfig() {
  return {
    primary: mapsEnv.primary,
    googleKey: mapsEnv.browserKey,
    googleMapId: mapsEnv.mapId,
    amapKey: amapSecurityCode() ? mapsEnv.amapKey : "",
    amapWorldMap: false,
  };
}
