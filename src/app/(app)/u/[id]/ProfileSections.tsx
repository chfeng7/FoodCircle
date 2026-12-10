"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { CHINA_VIEW, inDiscoveryRegion } from "@/lib/discovery-region";
import { AmapCanvas } from "@/components/maps/AmapCanvas";
import { GoogleMapCanvas } from "@/components/maps/GoogleMapCanvas";
import { useMapsConfig } from "@/components/maps/MapsProvider";
import { useProviderChoice } from "@/components/maps/useProviderChoice";
import { BUCKET_EMOJI, type Bucket, formatScore } from "@/lib/review";
import type { RestaurantPin } from "@/lib/types";

type FilterOption = { id: string; name: string };

export type RankedPlace = {
  id: string;
  name: string;
  location: FilterOption;
  cuisines: FilterOption[];
  categories: FilterOption[];
  bucket: Bucket;
  score: number | null;
};


export function ProfileRanking({ places }: { places: RankedPlace[] }) {
  const t = useTranslations("profilePage");
  const tr = useTranslations("review");
  const locale = useLocale();
  const [location, setLocation] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [category, setCategory] = useState("");

  if (places.length === 0) return <p className="text-sm text-ink-soft">{t("emptyRanking")}</p>;

  const options = (items: FilterOption[]) =>
    [...new Map(items.map((item) => [item.id, item])).values()].sort((a, b) => a.name.localeCompare(b.name, locale));
  const visible = places.filter(
    (place) =>
      (!location || place.location.id === location) &&
      (!cuisine || place.cuisines.some((item) => item.id === cuisine)) &&
      (!category || place.categories.some((item) => item.id === category)),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <RankingFilter label={t("location")} all={t("allLocations")} value={location} change={setLocation} options={options(places.map((place) => place.location))} />
        <RankingFilter label={t("cuisine")} all={t("allCuisines")} value={cuisine} change={setCuisine} options={options(places.flatMap((place) => place.cuisines))} />
        <RankingFilter label={t("foodCategory")} all={t("allCategories")} value={category} change={setCategory} options={options(places.flatMap((place) => place.categories))} />
      </div>
      {visible.length === 0 ? (
        <p className="text-sm text-ink-soft">{t("emptyFilter")}</p>
      ) : (
        <ol className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-paper">
          {visible.map((place, index) => (
            <li key={place.id} className="border-b border-line last:border-0">
              <Link href={`/r/${place.id}`} className="flex items-center gap-3 px-3 py-2.5">
                <span className="min-w-7 text-center text-sm font-semibold tabular-nums text-ink-soft">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{place.name}</span>
                  <span className="block truncate text-xs text-ink-soft">{place.location.name}</span>
                </span>
                <span className="shrink-0 text-sm font-bold text-tomato">
                  <span role="img" aria-label={tr(`bucket.${place.bucket}`)}>{BUCKET_EMOJI[place.bucket]}</span>
                  {place.score !== null && ` ${formatScore(place.score)}`}
                </span>
              </Link>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function RankingFilter({ label, all, value, change, options }: {
  label: string;
  all: string;
  value: string;
  change: (value: string) => void;
  options: FilterOption[];
}) {
  if (options.length === 0) return null;
  return (
    <select aria-label={label} value={value} onChange={(event) => change(event.target.value)} className="max-w-full rounded-full border border-line bg-paper px-3 py-1.5 text-sm">
      <option value="">{all}</option>
      {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
    </select>
  );
}

export function FootprintMap({ pins: allPins }: { pins: RestaurantPin[] }) {
  const pins = allPins.filter((pin) => inDiscoveryRegion(pin.country_code));
  const t = useTranslations("profilePage");
  const tm = useTranslations("map");
  const { enabled } = useMapsConfig();
  const { choice, both, choose, autoSwitched } = useProviderChoice("foodcircle.mapProvider");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<"map" | "list">("map");

  if (pins.length === 0) return <p className="text-sm text-ink-soft">{t("emptyFootprints")}</p>;

  const canvasPins = choice === "amap" ? pins.filter((pin) => pin.place_provider !== "google") : pins;
  const selected = canvasPins.find((pin) => pin.id === selectedId);
  const Canvas = choice === "amap" ? AmapCanvas : GoogleMapCanvas;
  const showMap = enabled && view === "map";

  return (
    <div className="flex flex-col gap-3">
      {enabled && (
        <div className="flex flex-wrap items-center gap-2">
          {(["map", "list"] as const).map((mode) => (
            <button type="button" key={mode} aria-pressed={view === mode} onClick={() => setView(mode)} className="rounded-full border border-line bg-paper px-3 py-1.5 text-sm aria-pressed:border-tomato aria-pressed:text-tomato">
              {tm(mode)}
            </button>
          ))}
          {both && showMap && (
            <select aria-label={t("mapProvider")} value={choice ?? ""} onChange={(event) => {
              setSelectedId(null);
              choose(event.target.value === "amap" ? "amap" : "google");
            }} className="ml-auto rounded-full border border-line bg-paper px-3 py-1.5 text-sm">
              <option value="" disabled>{t("mapProvider")}</option>
              <option value="google">{tm("providerGoogle")}</option>
              <option value="amap">{tm("providerAmap")}</option>
            </select>
          )}
        </div>
      )}
      {showMap ? (
        <>
          {autoSwitched && <p className="text-xs text-ink-soft">{tm("switchedToAmap")}</p>}
          {choice === "amap" && canvasPins.length < pins.length && (
            <p className="text-xs text-ink-soft">{tm("amapHiddenPins", { count: pins.length - canvasPins.length })}</p>
          )}
          {choice && canvasPins.length > 0 && (
            <div className="relative h-64 overflow-hidden rounded-[var(--radius-card)] border border-line bg-line/40">
              <Canvas key={choice} pins={canvasPins} selectedId={selectedId} onSelect={setSelectedId} onBackgroundClick={() => setSelectedId(null)} fallback={CHINA_VIEW} />
              {selected && (
                <Link href={`/r/${selected.id}`} className="absolute inset-x-3 bottom-3 z-10 rounded-xl bg-paper px-3 py-2 text-sm font-semibold shadow">
                  {selected.name} <span aria-hidden>↗</span>
                </Link>
              )}
            </div>
          )}
        </>
      ) : (
        <ul className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-paper">
          {pins.map((pin) => (
            <li key={pin.id} className="border-b border-line last:border-0">
              <Link href={`/r/${pin.id}`} className="block px-3 py-2.5 text-sm font-semibold">
                {pin.name}
                {pin.city_name && <span className="ml-2 text-xs font-normal text-ink-soft">{pin.city_name}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
