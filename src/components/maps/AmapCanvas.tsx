"use client";

/**
 * 高德版地图画布：和 Google 版功能一样（彩色图钉、点图钉选中、筛选变化时自动缩放）。
 * 高德不是 React 组件，所以用 useEffect 手动创建地图和标记，并在离开页面时销毁。
 */
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import type { AmapMap, AmapMarker } from "./amap";
import { amapLocation } from "./amap";
import type { MapCanvasProps } from "./canvas";
import { useAmap, useMapsConfig } from "./MapsProvider";
import { pinHtml } from "./PinBadge";

export function AmapCanvas({ pins, selectedId, onSelect, onBackgroundClick, fallback, camera, onPoint, onPlace, onViewChange }: MapCanvasProps) {
  const t = useTranslations("map");
  const locale = useLocale();
  const { AMap, failed } = useAmap();
  const { amapWorldMap } = useMapsConfig();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<AmapMap | null>(null);
  const markersRef = useRef(new Map<string, AmapMarker>());

  // 回调放进 ref：地图事件里总能拿到最新的函数，又不用因为函数变化而重建地图
  const onSelectRef = useRef(onSelect);
  const onBackgroundRef = useRef(onBackgroundClick);
  const events = useRef({ onPoint, onPlace, onViewChange });
  const positioned = useRef(false);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onBackgroundRef.current = onBackgroundClick;
    events.current = { onPoint, onPlace, onViewChange };
  });

  // 1) 创建地图（只做一次）
  useEffect(() => {
    if (!AMap || !containerRef.current) return;
    const map = new AMap.Map(containerRef.current, {
      center: [fallback.center.lng, fallback.center.lat],
      zoom: fallback.zoom,
      viewMode: "2D",
      isHotspot: Boolean(events.current.onPlace),
      lang: locale === "zh" ? "zh_cn" : "en",
      // 海外底图：Key 开通了"世界地图"权限才能打开（NEXT_PUBLIC_AMAP_WORLD_MAP=true）。
      // 没开通就打开的话，高德连国内的地图都画不出来，只剩一片灰色网格。
      ...(amapWorldMap ? { showOversea: true } : {}),
    });
    map.on("click", (event) => {
      const point = amapLocation(event.lnglat);
      if (point && events.current.onPoint) events.current.onPoint(point);
      else onBackgroundRef.current();
    });
    map.on("hotspotclick", ({ id, name, lnglat }) => {
      const point = amapLocation(lnglat);
      if (!point) return;
      if (events.current.onPoint) return events.current.onPoint(point);
      if (!id || !name) return;
      events.current.onPlace?.({ key: id, main: name, secondary: "", distanceMeters: null,
        pick: { provider: "amap", poi: { id, name, ...point, address: "", city: "", type: "" } } });
    });
    const reportView = () => {
      const c = map.getCenter();
      events.current.onViewChange?.({ center: { lng: c.getLng(), lat: c.getLat() }, zoom: map.getZoom() });
    };
    map.on("complete", reportView);
    map.on("moveend", reportView);
    mapRef.current = map;
    positioned.current = false;
    const markers = markersRef.current;
    return () => {
      markers.clear();
      map.destroy();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [AMap]);

  // 2) 店的列表变化时：重建标记，并缩放到刚好装下所有店
  const pinsKey = pins.map((p) => p.id).join(",");
  useEffect(() => {
    const map = mapRef.current;
    if (!AMap || !map) return;
    const markers = markersRef.current;
    map.remove([...markers.values()]);
    markers.clear();

    for (const p of pins) {
      const marker = new AMap.Marker({
        position: [p.lng, p.lat],
        content: pinHtml(p, p.id === selectedId),
        anchor: "center",
        title: p.name,
        zIndex: p.id === selectedId ? 1000 : 100,
      });
      marker.on("click", () => onSelectRef.current(p.id));
      markers.set(p.id, marker);
    }
    const list = [...markers.values()];
    map.add(list);

    // Keep the area the user is viewing when typing after a place preview.
    if (events.current.onViewChange && positioned.current && !selectedId && !camera) return;
    positioned.current = true;

    if (camera) map.setZoomAndCenter(camera.zoom, [camera.center.lng, camera.center.lat]);
    else if (pins.length === 0) map.setZoomAndCenter(fallback.zoom, [fallback.center.lng, fallback.center.lat]);
    else if (pins.length === 1) map.setZoomAndCenter(15, [pins[0].lng, pins[0].lat]);
    else map.setFitView(list, false, [60, 60, 60, 60]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [AMap, pinsKey, camera]);

  // 3) 选中的店变化时：只更新图钉样式（放大、置顶）
  useEffect(() => {
    for (const p of pins) {
      const marker = markersRef.current.get(p.id);
      if (!marker) continue;
      marker.setContent(pinHtml(p, p.id === selectedId));
      marker.setzIndex(p.id === selectedId ? 1000 : 100);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" />
      {failed && (
        <p className="absolute inset-x-4 top-4 rounded-2xl bg-paper p-4 text-sm text-tomato shadow">
          {t("loadFailed")}
        </p>
      )}
    </div>
  );
}
