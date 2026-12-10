"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AmapCanvas } from "@/components/maps/AmapCanvas";
import { GoogleMapCanvas } from "@/components/maps/GoogleMapCanvas";
import { useMapsConfig } from "@/components/maps/MapsProvider";
import { PinBadge } from "@/components/maps/PinBadge";
import { useProviderChoice } from "@/components/maps/useProviderChoice";
import { distanceMeters, NEARBY_RADIUS_METERS, wgs84ToGcj02, type LngLat } from "@/lib/coords";
import type { MapView } from "@/components/maps/canvas";
import type { MapProvider } from "@/lib/env";
import { CHINA_VIEW, inDiscoveryRegion } from "@/lib/discovery-region";
import { formatDistance, type ManualPlaceInput, type PlacePick, type PlaceSearchResult } from "@/lib/place-pick";
import type { RestaurantPin } from "@/lib/types";
import { ProviderResults } from "./add/AddRestaurant";
import { ManualAdd } from "./add/ManualAdd";
import { addRestaurant, type AddRestaurantResult, previewGooglePlace } from "./r/actions";

type PlaceError = Extract<AddRestaurantResult, { error: string }>["error"] | "location";
type Selection = { kind: "saved"; pin: RestaurantPin } | { kind: "result"; result: PlaceSearchResult; pin: RestaurantPin | null };

function previewPin(result: PlaceSearchResult, point: LngLat, city: string | null, country: string): RestaurantPin {
  return {
    id: `preview:${result.pick.provider}:${result.key}`, place_id: result.key, place_provider: result.pick.provider,
    name: result.main, formatted_address: result.secondary, city_name: city, country_code: country, ...point,
    review_count: 0, avg_score: null, must_eat_count: 0, avoid_count: 0, return_pct: null,
    typical_price_tier: null, last_reviewed_at: null, is_blind: false, reviewed_by_me: false,
  };
}

export function FoodMap({ pins, focusSearch }: { pins: RestaurantPin[]; focusSearch: boolean }) {
  const t = useTranslations("discovery");
  const tm = useTranslations("map");
  const ta = useTranslations("add");
  const router = useRouter();
  const { enabled, amap } = useMapsConfig();
  const { choice, both, choose } = useProviderChoice("foodcircle.mapProvider");
  const [picking, setPicking] = useState(false);
  const [pickedPoint, setPickedPoint] = useState<LngLat>();
  const [locating, setLocating] = useState(false);
  const [locationNotice, setLocationNotice] = useState<"location" | "outsideRegion" | null>(null);
  const [query, setQuery] = useState("");
  const [near, setNear] = useState<LngLat | null>(null);
  const [mapArea, setMapArea] = useState<(MapView & { provider: MapProvider }) | null>(null);
  const [national, setNational] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [manual, setManual] = useState(false);
  const [error, setError] = useState<PlaceError | null>(null);
  const [saving, startSaving] = useTransition();
  const searchRef = useRef<HTMLInputElement>(null);
  const selectionVersion = useRef(0);
  const savedIds = useMemo(() => new Set(pins.map((p) => `${p.place_provider}:${p.place_id}`)), [pins]);
  const term = query.trim().toLowerCase();
  const gpsCenter = near && choice === "amap" ? wgs84ToGcj02(near) : near;
  const areaCenter = mapArea && mapArea.provider === choice && mapArea.zoom >= 7 ? mapArea.center : null;
  const center = national ? null : gpsCenter ?? areaCenter;
  const canSearch = national || !!center;
  // Compare saved places in one coordinate system, regardless of which provider recorded them.
  const distanceOrigin = center && (choice === "google" ? wgs84ToGcj02(center) : center);
  const localMatches = term && canSearch ? pins
    .filter((p) => [p.name, p.city_name, p.formatted_address].some((s) => s?.toLowerCase().includes(term)))
    .map((pin) => ({ pin, distance: distanceOrigin ? distanceMeters(distanceOrigin, pin.place_provider === "google" ? wgs84ToGcj02(pin) : pin) : null }))
    .filter(({ distance }) => distance == null || distance <= NEARBY_RADIUS_METERS)
    .sort((a, b) => (a.distance ?? 0) - (b.distance ?? 0)) : [];
  const selectedPin = selection?.pin;
  const shownPins = selection ? (selectedPin ? [selectedPin] : []) : pins;
  const canvasPins = choice === "amap" ? shownPins.filter((p) => p.place_provider !== "google") : shownPins;
  const camera = useMemo(() => near && !selectedPin
    ? { center: choice === "amap" ? wgs84ToGcj02(near) : near, zoom: 16 }
    : undefined, [near, choice, selectedPin]);
  const Canvas = choice === "google" ? GoogleMapCanvas : AmapCanvas;
  const selectionName = selection?.kind === "result" ? selection.result.main : selectedPin?.name;
  const selectionAddress = selection?.kind === "result" ? selection.result.secondary : selectedPin?.formatted_address;

  function select(place: Selection | null) {
    selectionVersion.current++;
    setSelection(place);
    setError(null);
    setQuery("");
  }

  async function preview(result: PlaceSearchResult) {
    const existing = pins.find((p) => p.place_provider === result.pick.provider && p.place_id === result.key);
    if (existing) return select({ kind: "saved", pin: existing });
    const pick = result.pick;
    if (pick.provider === "amap") {
      select({ kind: "result", result, pin: previewPin(result, { lat: pick.poi.lat, lng: pick.poi.lng }, pick.poi.city, "CN") });
      return;
    }
    if (pick.provider !== "google") return;
    select({ kind: "result", result, pin: null });
    const version = selectionVersion.current;
    try {
      const point = await previewGooglePlace(pick.placeId);
      if (version !== selectionVersion.current) return;
      if (point) setSelection({ kind: "result", result, pin: previewPin(result, { lat: point.lat, lng: point.lng }, point.city, point.country) });
      else setError("notFound");
    } catch { if (version === selectionVersion.current) setError("unknown"); }
  }

  function save(pick: PlacePick) {
    setError(null);
    startSaving(async () => {
      try {
        const result = await addRestaurant(pick);
        if ("error" in result) setError(result.error);
        else router.push(`/r/${result.id}`);
      } catch { setError("unknown"); }
    });
  }

  const locationRequest = useRef(0);
  function locate() {
    const request = ++locationRequest.current;
    setLocationNotice(null);
    if (!navigator.geolocation) return setLocationNotice("location");
    setLocating(true);
    function fail(reason: "location" | "outsideRegion") {
      if (locationRequest.current !== request) return;
      setLocating(false);
      setLocationNotice(reason);
    }
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      try {
        const { iso1A2Code } = await import("@rapideditor/country-coder");
        if (request !== locationRequest.current) return;
        if (!inDiscoveryRegion(iso1A2Code([coords.longitude, coords.latitude], { level: "territory" }))) return fail("outsideRegion");
        setNear({ lat: coords.latitude, lng: coords.longitude });
        setLocating(false);
      } catch { fail("location"); }
    }, () => fail("location"), { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }
  useEffect(() => {
    if (enabled) locate();
    return () => { locationRequest.current++; };
  }, [enabled]);

  function localList(places: typeof localMatches) {
    return <ul className="divide-y divide-line">
      {places.map(({ pin: p, distance }) => <li key={p.id}>
        <button type="button" onClick={() => select({ kind: "saved", pin: p })} className="flex w-full items-center gap-3 py-2.5 text-left">
          <PinBadge pin={p} /><span className="min-w-0">
            <span className="block truncate font-semibold">{p.name}</span>
            <span className="block truncate text-xs text-ink-soft">{[formatDistance(distance), p.formatted_address || p.city_name].filter(Boolean).join(" · ")}</span>
          </span>
        </button>
      </li>)}
    </ul>;
  }

  if (manual) return <div className="py-4"><ManualAdd initialPoint={pickedPoint} initialName={query.trim()} near={near} busy={saving}
    errorText={error ? ta(`errors.${error}`) : null}
    onSubmit={(place: ManualPlaceInput) => save({ provider: "manual", place })}
    onCancel={() => { setManual(false); setError(null); }} /></div>;

  return <div className="flex flex-1 flex-col gap-3 pb-5">
    <header className="pt-2">
      <div className="flex items-center gap-2 rounded-2xl border border-line bg-paper px-3 focus-within:border-tomato">
        <span className="text-lg text-ink-soft" aria-hidden="true">⌕</span>
        <input ref={searchRef} type="search" autoFocus={focusSearch} aria-label={t("placeholder")} placeholder={t("placeholder")}
          value={query} onChange={(e) => { selectionVersion.current++; setSelection(null); setError(null); setQuery(e.target.value); }}
          className="min-w-0 flex-1 py-3 outline-none" enterKeyHint="search" />
      </div>
    </header>
    {error && <p role="alert" className="text-sm text-tomato-dark">{ta(`errors.${error}`)}</p>}
    {term && <div>
      <div className="mb-2 flex items-center gap-2 text-xs">
        <button type="button" aria-pressed={!national} onClick={() => setNational(false)} className="rounded-full border border-line px-3 py-1.5 aria-pressed:bg-ink aria-pressed:text-paper">{t("nearby")}</button>
        <button type="button" aria-pressed={national} onClick={() => setNational(true)} className="rounded-full border border-line px-3 py-1.5 aria-pressed:bg-ink aria-pressed:text-paper">{t("national")}</button>
        {center && <span className="text-ink-soft">{t(near ? "aroundMe" : "aroundMap", { km: NEARBY_RADIUS_METERS / 1000 })}</span>}
      </div>
      <div className="max-h-[36dvh] overflow-auto rounded-card border border-line bg-paper px-4 py-3">
      {!canSearch && <p role="status" className="text-sm text-ink-soft">{t(locating ? "findingOrigin" : "chooseArea")}</p>}
      {localMatches.length > 0 && <section><h2 className="text-xs font-semibold text-ink-soft">{t("saved")}</h2>{localList(localMatches)}</section>}
      {canSearch && term.length >= 2 && choice && <ProviderResults key={`${choice}:${national}`} provider={choice} query={query} near={center} onPick={preview} savedIds={savedIds} />}
      {canSearch && term.length < 2 && localMatches.length === 0 && <p className="text-sm text-ink-soft">{t("twoChars")}</p>}
      {canSearch && !choice && term.length >= 2 && localMatches.length === 0 && <p className="text-sm text-ink-soft">{t("noSaved")}</p>}
      </div>
    </div>}
      {both && <select value={choice ?? ""} aria-label={t("source")} onChange={(e) => { choose(e.target.value === "google" ? "google" : "amap"); select(null); }}
        className="rounded-full border border-line bg-paper p-1.5"><option value="amap">{tm("providerAmap")}</option><option value="google">{tm("providerGoogle")}</option></select>}
    {selection && <article className="rounded-card border border-line bg-paper p-4">
      <div className="flex items-start justify-between gap-3">
        <div><h2 className="font-bold">{selectionName}</h2><p className="text-sm text-ink-soft">{selectionAddress}</p></div>
        <button type="button" aria-label={t("close")} onClick={() => select(null)} className="px-2 text-lg">×</button>
      </div>
      {selection.kind === "saved" && choice === "amap" && selection.pin.place_provider === "google" &&
        <p className="mt-2 text-xs text-ink-soft">{t("googleOnly")}</p>}
      {selection.kind === "saved" ? <Link href={`/r/${selection.pin.id}`} className="mt-3 inline-block rounded-full bg-tomato-dark px-4 py-2 text-sm font-semibold text-white">{t("details")}</Link> :
        <button type="button" disabled={saving || !selection.pin} onClick={() => save(selection.result.pick)} className="mt-3 rounded-full bg-tomato-dark px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{t("addPlace")}</button>}
    </article>}
    {locationNotice && !term && <p role="status" className="text-sm text-ink-soft">{ta(`errors.${locationNotice}`)}</p>}
    {enabled && choice ? <section className="relative isolate min-h-80 flex-1 overflow-hidden rounded-card border border-line bg-line/40">
      <Canvas key={choice} pins={canvasPins} selectedId={selectedPin?.id ?? null} fallback={CHINA_VIEW} camera={camera}
        onViewChange={(view) => setMapArea({ ...view, provider: choice })}
        onSelect={(id) => {
          const p = pins.find((p) => p.id === id);
          if (p && picking) { setPickedPoint({ lat: p.lat, lng: p.lng }); setPicking(false); setManual(true); }
          else if (p) select({ kind: "saved", pin: p });
        }}
        onPlace={preview}
        onPoint={picking ? (point) => { setPickedPoint(point); setPicking(false); setManual(true); } : undefined}
        onBackgroundClick={() => {}} />
      {picking && <p role="status" className="pointer-events-none absolute inset-x-3 top-3 rounded-xl bg-paper p-2 text-center text-sm shadow">{t("tapPoint")}</p>}
      <div className="absolute right-3 bottom-8 flex flex-col items-end gap-2">
        <button type="button" disabled={locating} onClick={() => { setSelection(null); setNational(false); locate(); }}
          className="rounded-full border border-line bg-paper px-4 py-2 text-sm font-semibold shadow">{locating ? ta("locating") : t("myLocation")}</button>
        {amap && choice === "amap" && <button type="button" aria-pressed={picking} onClick={() => { setPicking(!picking); setError(null); }}
          className="rounded-full bg-tomato-dark px-4 py-2 text-sm font-semibold text-white shadow">{picking ? t("cancelPin") : t("addPin")}</button>}
      </div>
    </section> : <p role="status" className="text-sm text-ink-soft">{enabled ? t("mapLoading") : t("mapUnavailable")}</p>}
  </div>;
}
