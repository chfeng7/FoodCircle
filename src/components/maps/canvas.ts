/** 两种地图画布（高德 / Google）共用的参数 */
import type { RestaurantPin } from "@/lib/types";
import type { LngLat } from "@/lib/coords";
import type { PlaceSearchResult } from "@/lib/place-pick";

export type MapView = { center: { lat: number; lng: number }; zoom: number };

export type MapCanvasProps = {
  pins: RestaurantPin[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** 点地图空白处（用来关闭底部卡片） */
  onBackgroundClick: () => void;
  /** 没有店时默认看哪里 */
  fallback: MapView;
  camera?: MapView;
  onViewChange?: (view: MapView) => void;
  onPoint?: (point: LngLat) => void;
  onPlace?: (result: PlaceSearchResult) => void;
};
