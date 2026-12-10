"use client";

/**
 * 在高德地图上选一个位置：地图正中间固定一个 📍，拖动地图让它对准目标位置。
 * 每次拖动 / 缩放停下来，都会回调 onChange(地图中心的坐标)；坐标是高德的坐标系（中国境内 GCJ-02）。
 *   target：想让地图移到哪里（例如"用我现在的位置"、按地址找到的位置）。
 *           seq 每次都不一样，所以即使是同一个点，再点一次也会移回去。
 */
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import type { LngLat } from "@/lib/coords";
import type { AmapMap } from "./amap";
import { useAmap } from "./MapsProvider";

export type PickerTarget = LngLat & { seq: number };

const CHINA_VIEW = { center: [105, 35] as [number, number], zoom: 4 }; // 还没有位置时先看全国
const CLOSE_ZOOM = 17; // 有位置时放大到街道

export function AmapLocationPicker({
  target,
  onChange,
}: {
  target: PickerTarget | null;
  onChange: (position: LngLat) => void;
}) {
  const t = useTranslations("map");
  const locale = useLocale();
  const { AMap, failed } = useAmap();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<AmapMap | null>(null);

  // 放进 ref：地图事件里总能拿到最新的值，又不用因为它们变化而重建地图
  const onChangeRef = useRef(onChange);
  const targetRef = useRef(target);
  useEffect(() => {
    onChangeRef.current = onChange;
    targetRef.current = target;
  });

  // 1) 创建地图（高德加载好后只做一次）
  useEffect(() => {
    if (!AMap || !containerRef.current) return;
    const start = targetRef.current;
    const map = new AMap.Map(containerRef.current, {
      center: start ? [start.lng, start.lat] : CHINA_VIEW.center,
      zoom: start ? CLOSE_ZOOM : CHINA_VIEW.zoom,
      viewMode: "2D",
      lang: locale === "zh" ? "zh_cn" : "en",
    });
    const report = () => {
      const c = map.getCenter();
      onChangeRef.current({ lng: c.getLng(), lat: c.getLat() });
    };
    map.on("moveend", report);
    if (start) report(); // 一开始就有位置（例如已经定位过）：先报一次
    mapRef.current = map;
    return () => {
      map.destroy();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [AMap]);

  // 2) 外面给了新的目标位置 → 地图移过去（停下来时会触发 moveend，再回调 onChange）
  const seq = target?.seq;
  useEffect(() => {
    const goal = targetRef.current;
    if (seq == null || !goal || !mapRef.current) return;
    mapRef.current.setZoomAndCenter(CLOSE_ZOOM, [goal.lng, goal.lat]);
  }, [seq]);

  return (
    <div className="relative h-64 overflow-hidden rounded-[var(--radius-card)] border border-line bg-line/40">
      <div ref={containerRef} className="h-full w-full" />
      {/* 固定在正中间的图钉：图钉的尖（底部）对准地图中心，中心再加一个小点方便对准 */}
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-full text-4xl leading-none drop-shadow"
      >
        📍
      </span>
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2 size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink/70"
      />
      {failed && (
        <p className="absolute inset-x-3 top-3 rounded-2xl bg-paper p-3 text-sm text-tomato shadow">{t("loadFailed")}</p>
      )}
    </div>
  );
}
