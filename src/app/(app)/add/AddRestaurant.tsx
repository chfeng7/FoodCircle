"use client";

import { useTranslations } from "next-intl";
import { type PlaceSearchState, useAmapPlaceSearch, useGooglePlaceSearch } from "@/components/maps/usePlaceSearch";
import type { LngLat } from "@/lib/coords";
import type { MapProvider } from "@/lib/env";
import { formatDistance, type PlaceSearchResult } from "@/lib/place-pick";

type Props = {
  query: string;
  near: LngLat | null;
  savedIds: Set<string>;
  onPick: (result: PlaceSearchResult) => void;
};

export function ProviderResults({ provider, ...props }: Props & { provider: MapProvider }) {
  return provider === "amap" ? <AmapResults {...props} /> : <GoogleResults {...props} />;
}

function AmapResults(props: Props) {
  const search = useAmapPlaceSearch({ query: props.query, near: props.near });
  return <Results {...props} search={search} source="高德地图" provider="amap" />;
}

function GoogleResults(props: Props) {
  const search = useGooglePlaceSearch({ query: props.query, near: props.near, chinaOnly: true });
  return <Results {...props} search={search} source="Google Maps" provider="google" />;
}

function Results({ search, onPick, source, provider, savedIds, near }: Props & { search: PlaceSearchState; source: string; provider: MapProvider }) {
  const t = useTranslations("discovery");
  const results = search.results.filter((r) => !savedIds.has(`${provider}:${r.key}`));
  return (
    <section aria-label={source} className="mt-2">
      <p className="mb-1 text-xs font-semibold text-ink-soft">{source}</p>
      {search.loading ? <p role="status" className="py-2 text-sm text-ink-soft">{t("searching")}</p> :
        results.length ? <ul className="divide-y divide-line">
          {results.map((r) => <li key={r.key}>
            <button type="button" onClick={() => onPick(r)} className="block w-full py-2 text-left">
              <span className="block font-semibold">{r.main}</span>
              <span className="block text-xs text-ink-soft">{[r.secondary, formatDistance(r.distanceMeters)].filter(Boolean).join(" · ")}</span>
            </button>
          </li>)}
        </ul> : <p role="status" className="py-2 text-sm text-ink-soft">{t(near ? "noNearby" : "noMore")}</p>}
    </section>
  );
}
