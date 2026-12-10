/**
 * 用户在搜索结果里选中的一家店，交给服务器去"建店（或找到已有的店）"。
 * 浏览器和服务器都会用到这个类型，所以这里不能 import 任何只能在服务器用的东西。
 *
 *   Google：只传 place id，服务器用自己的 key 向 Google 核对资料
 *   高德  ：搜索结果里已经有完整资料，直接传过去，服务器检查格式后保存
 *           （朋友之间的私密网站，信任成员提交的数据；以后需要时可以加服务器核对）
 */
export type AmapPoiInput = {
  id: string;
  name: string;
  address: string;
  lng: number;
  lat: number;
  city: string; // 城市名（高德的 cityname / adname / pname 里第一个有值的）
  type: string; // 高德分类，如 "餐饮服务;中餐厅;火锅店"
};

/**
 * 手动添加：地图服务里搜不到的店（新开的、小店、路边摊……），成员自己填店名、在高德地图上选位置。
 * 坐标和高德地图一致（中国境内 GCJ-02），所以能准确画在高德地图上。
 */
export type ManualPlaceInput = {
  name: string;
  address: string; // 可以为空
  lng: number;
  lat: number;
  city: string; // 高德根据位置查到的城市名（如"北京市"）；可以为空
};

export type PlacePick =
  | { provider: "google"; placeId: string }
  | { provider: "amap"; poi: AmapPoiInput }
  | { provider: "manual"; place: ManualPlaceInput };

/** 搜索框里显示的一条候选结果 */
export type PlaceSearchResult = {
  key: string;
  main: string; // 店名
  secondary: string; // 地址
  distanceMeters: number | null;
  pick: PlacePick;
};

/** 把米换算成 "350 m" / "2.4 km" */
export function formatDistance(meters: number | null): string {
  if (meters == null || !Number.isFinite(meters) || meters < 0) return "";
  return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`;
}
