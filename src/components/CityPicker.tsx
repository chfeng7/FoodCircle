"use client";

/**
 * "所在城市"选择器。
 *   - 配置了 Google 地图：输入城市名 → 选 Google 的候选城市，自动填好城市、国家、城市 id
 *     （城市名统一存英文，和餐厅的城市名一致，首页才能自动筛到你的城市）
 *   - 没配置 Google、Google 打不开（例如在中国大陆），或者点了"手动填写"：
 *     用"国家下拉框 + 城市输入框"（高德的城市搜索不支持海外城市名，所以不用高德）
 * 提交的表单字段：country、city、city_place_id
 */
import { useMapsLibrary } from "@vis.gl/react-google-maps";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { CountrySelect, Field, inputClass } from "@/components/form";
import { useGoogleStatus, useMapsConfig } from "@/components/maps/MapsProvider";
import { useGooglePlaceSearch } from "@/components/maps/usePlaceSearch";
import type { CountryOption } from "@/lib/countries";

type Props = {
  defaultCity: string | null;
  defaultCityPlaceId: string | null;
  defaultCountry: string | null;
  countries: { common: CountryOption[]; others: CountryOption[] };
};

export function CityPicker(props: Props) {
  const { google } = useMapsConfig();
  const googleStatus = useGoogleStatus();
  const [manual, setManual] = useState(false);
  if (!google || manual || googleStatus === "failed") return <CityFallback {...props} />;
  return <CitySearch {...props} onManual={() => setManual(true)} />;
}

function CityFallback({ defaultCity, defaultCountry, countries }: Props) {
  const t = useTranslations("profile");
  return (
    <>
      <Field label={t("country")}>
        <CountrySelect
          name="country"
          defaultValue={defaultCountry}
          options={countries}
          placeholder={t("countryPlaceholder")}
        />
      </Field>
      <Field label={t("city")}>
        <input
          name="city"
          maxLength={80}
          defaultValue={defaultCity ?? ""}
          placeholder={t("cityPlaceholder")}
          className={inputClass}
        />
      </Field>
    </>
  );
}

type City = { name: string; placeId: string | null; country: string | null; label: string };

function CitySearch({ defaultCity, defaultCityPlaceId, defaultCountry, onManual }: Props & { onManual: () => void }) {
  const t = useTranslations("profile");
  const places = useMapsLibrary("places");
  const search = useGooglePlaceSearch({ types: ["(cities)"] });
  const [city, setCity] = useState<City | null>(
    defaultCity
      ? { name: defaultCity, placeId: defaultCityPlaceId, country: defaultCountry, label: defaultCity }
      : null,
  );
  const [editing, setEditing] = useState(!defaultCity);
  const [busy, setBusy] = useState(false);

  async function choose(placeId: string, label: string) {
    if (!places) return;
    setBusy(true);
    try {
      // 再向 Google 要这座城市的英文名和国家代码
      const place = new places.Place({ id: placeId, requestedLanguage: "en" });
      await place.fetchFields({ fields: ["displayName", "addressComponents"] });
      const country =
        place.addressComponents?.find((c) => c.types.includes("country"))?.shortText?.toUpperCase() ?? null;
      setCity({ name: place.displayName ?? label, placeId, country, label });
      setEditing(false);
      search.reset();
    } catch (err) {
      console.error("[CityPicker]", err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <span className="mb-1.5 block text-sm font-semibold text-ink-soft">{t("city")}</span>

      {/* 真正提交的值 */}
      <input type="hidden" name="city" value={city?.name ?? ""} />
      <input type="hidden" name="city_place_id" value={city?.placeId ?? ""} />
      <input type="hidden" name="country" value={city?.country ?? ""} />

      {city && !editing ? (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className={`${inputClass} flex items-center justify-between text-left`}
        >
          <span>📍 {city.label}</span>
          <span className="text-sm text-tomato">{t("changeCity")}</span>
        </button>
      ) : (
        <div className="relative">
          <input
            type="search"
            value={search.query}
            onChange={(e) => search.setQuery(e.target.value)}
            placeholder={t("cityPlaceholder")}
            className={inputClass}
            autoComplete="off"
          />
          {(search.results.length > 0 || busy) && (
            <ul className="absolute inset-x-0 top-full z-20 mt-1 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-paper shadow-lg">
              {search.results.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => choose(r.key, [r.main, r.secondary].filter(Boolean).join(", "))}
                    className="block w-full px-4 py-3 text-left active:bg-cream"
                  >
                    <span className="font-semibold">{r.main}</span>
                    <span className="ml-2 text-sm text-ink-soft">{r.secondary}</span>
                  </button>
                </li>
              ))}
              <li className="px-4 py-1 text-right text-[11px] text-ink-soft">Powered by Google Maps</li>
            </ul>
          )}
          <div className="mt-1 flex gap-4 text-sm text-ink-soft">
            {city && (
              <button type="button" onClick={() => setEditing(false)}>
                {t("cancel")}
              </button>
            )}
            <button type="button" onClick={onManual} className="underline">
              {t("manualCity")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
