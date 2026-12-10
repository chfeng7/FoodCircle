"use client";

/** Google 版地图画布：彩色图钉 + 筛选变化时自动缩放到刚好装下所有店 */
import { AdvancedMarker, Map as GoogleMap, useMap } from "@vis.gl/react-google-maps";
import { useEffect } from "react";
import type { RestaurantPin } from "@/lib/types";
import type { MapCanvasProps, MapView } from "./canvas";
import { useMapsConfig } from "./MapsProvider";
import { PinBadge } from "./PinBadge";

export function GoogleMapCanvas({ pins, selectedId, onSelect, onBackgroundClick, fallback, camera, onViewChange }: MapCanvasProps) {
  const { mapId } = useMapsConfig();
  return (
    <GoogleMap
      mapId={mapId}
      defaultCenter={fallback.center}
      defaultZoom={fallback.zoom}
      gestureHandling="greedy"
      disableDefaultUI
      clickableIcons={false}
      onClick={onBackgroundClick}
      onIdle={({ map }) => {
        const center = map.getCenter();
        const zoom = map.getZoom();
        if (center && zoom != null) onViewChange?.({ center: center.toJSON(), zoom });
      }}
      className="absolute inset-0"
    >
      {pins.map((p) => (
        <AdvancedMarker
          key={p.id}
          position={{ lat: p.lat, lng: p.lng }}
          title={p.name}
          zIndex={p.id === selectedId ? 1000 : undefined}
          onClick={() => onSelect(p.id)}
        >
          <PinBadge pin={p} selected={p.id === selectedId} />
        </AdvancedMarker>
      ))}
      <FitToPins pins={pins} fallback={fallback} camera={camera} />
    </GoogleMap>
  );
}

/** 筛选条件变化时，把地图缩放到刚好装下所有图钉 */
function FitToPins({ pins, fallback, camera }: { pins: RestaurantPin[]; fallback: MapView; camera?: MapView }) {
  const map = useMap();
  const key = pins.map((p) => p.id).join(",");

  useEffect(() => {
    if (!map) return;
    if (camera) {
      map.setCenter(camera.center);
      map.setZoom(camera.zoom);
    } else if (pins.length === 0) {
      map.setCenter(fallback.center);
      map.setZoom(fallback.zoom);
    } else if (pins.length === 1) {
      map.setCenter({ lat: pins[0].lat, lng: pins[0].lng });
      map.setZoom(15);
    } else {
      const bounds = new google.maps.LatLngBounds();
      pins.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
      map.fitBounds(bounds, 60);
    }
    // 只在"显示哪些店"变化时重新缩放，用户自己拖动地图后不会被拉回去
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, key, camera]);

  return null;
}
