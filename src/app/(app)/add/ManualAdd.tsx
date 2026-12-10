"use client";

/**
 * 手动添加一家店：高德里搜不到的店（新开的、小店、路边摊……）
 *   1. 店名：默认带上刚才搜索的文字
 *   2. 位置：拖动地图，让中间的 📍 对准店；也可以"用我现在的位置"，或输入地址后点"按地址找"
 *   3. 地址：地图停下来后，自动填上高德查到的地址（自己改过就不再覆盖）
 * 坐标和高德地图一致（中国境内 GCJ-02），所以手动添加的店能准确画在高德地图上。
 */
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { inputClass } from "@/components/form";
import { type AmapGeocoder, type AmapRawPoi, amapCity, amapLocation, amapText } from "@/components/maps/amap";
import { AmapLocationPicker, type PickerTarget } from "@/components/maps/AmapLocationPicker";
import { useAmap } from "@/components/maps/MapsProvider";
import { type LngLat, wgs84ToGcj02 } from "@/lib/coords";
import type { ManualPlaceInput } from "@/lib/place-pick";

type Notice = "location" | "addressNotFound";

const labelClass = "mb-1.5 block text-sm font-semibold text-ink-soft";

export function ManualAdd({
  initialName,
  initialPoint,
  near,
  busy,
  errorText,
  onSubmit,
  onCancel,
}: {
  initialName: string;
  initialPoint?: LngLat;
  /** 搜索页已经拿到的手机定位（WGS-84）；没有时打开后会自动定位一次 */
  near: LngLat | null;
  busy: boolean;
  errorText: string | null;
  onSubmit: (place: ManualPlaceInput) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("add");
  const { AMap } = useAmap();
  const [name, setName] = useState(initialName);
  const [address, setAddress] = useState("");
  const addressEdited = useRef(false); // 自己改过地址后，移动地图不再自动覆盖
  const [city, setCity] = useState("");
  const [position, setPosition] = useState<LngLat | null>(null);
  const seq = useRef(0);
  const [target, setTarget] = useState<PickerTarget | null>(() =>
    initialPoint ? { ...initialPoint, seq: ++seq.current } : near ? { ...wgs84ToGcj02(near), seq: ++seq.current } : null,
  );
  const [locating, setLocating] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const geocoderRef = useRef<AmapGeocoder | null>(null);
  const lookupId = useRef(0);

  function moveTo(p: LngLat) {
    setTarget({ ...p, seq: ++seq.current });
  }

  function geocoder() {
    if (!AMap) return null;
    geocoderRef.current ??= new AMap.Geocoder({ city: "全国" });
    return geocoderRef.current;
  }

  function locate() {
    if (!navigator.geolocation) return setNotice("location");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        setNotice(null);
        // 手机定位是 WGS-84，高德地图在国内用 GCJ-02：换算后再放到地图上
        moveTo(wgs84ToGcj02({ lng: pos.coords.longitude, lat: pos.coords.latitude }));
      },
      () => {
        setLocating(false);
        setNotice("location");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60 * 1000 },
    );
  }

  // 还没有位置：打开后自动定位一次（打卡时人一般就在店里）
  useEffect(() => {
    if (!near && !initialPoint) locate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 地图停下来：记下位置，再查这个位置的地址和城市
  function onMove(p: LngLat) {
    setPosition(p);
    const g = geocoder();
    if (!g) return;
    const id = ++lookupId.current;
    g.getAddress([p.lng, p.lat], (status, result) => {
      if (id !== lookupId.current || status !== "complete" || typeof result === "string") return;
      setCity(amapCity(result.regeocode?.addressComponent));
      if (!addressEdited.current) setAddress(amapText(result.regeocode?.formattedAddress));
    });
  }

  // 输入地址后"按地址找"：地图移到那里
  function findAddress() {
    const g = geocoder();
    const text = address.trim();
    if (!g || !text) return;
    g.getLocation(text, (status, result) => {
      const loc =
        status === "complete" && typeof result !== "string"
          ? amapLocation(result.geocodes?.[0]?.location as AmapRawPoi["location"])
          : null;
      if (!loc) return setNotice("addressNotFound");
      setNotice(null);
      addressEdited.current = true; // 保留你输入的地址
      moveTo(loc);
    });
  }

  function submit() {
    if (!name.trim() || !position) return;
    onSubmit({ name: name.trim(), address: address.trim(), lng: position.lng, lat: position.lat, city });
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-bold">{t("manualTitle")}</h2>
        <p className="mt-1 text-sm text-ink-soft">{t("manualHint")}</p>
      </div>

      <label>
        <span className={labelClass}>{t("manualName")}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={inputClass} />
      </label>

      <div>
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-sm font-semibold text-ink-soft">{t("manualLocation")}</span>
          <button
            type="button"
            onClick={locate}
            disabled={locating}
            className="text-sm font-semibold text-tomato disabled:opacity-60"
          >
            {locating ? t("locating") : t("useMyLocation")}
          </button>
        </div>
        <AmapLocationPicker target={target} onChange={onMove} />
        <p className="mt-1.5 text-xs text-ink-soft">{t("pickOnMap")}</p>
      </div>

      <div>
        <span className={labelClass}>{t("manualAddress")}</span>
        <div className="flex gap-2">
          <input
            value={address}
            onChange={(e) => {
              addressEdited.current = true;
              setAddress(e.target.value);
            }}
            maxLength={300}
            placeholder={t("manualAddressPlaceholder")}
            className={inputClass}
          />
          <button
            type="button"
            onClick={findAddress}
            disabled={!address.trim()}
            className="shrink-0 rounded-2xl border border-line bg-paper px-3 text-sm font-semibold disabled:opacity-50"
          >
            {t("findAddress")}
          </button>
        </div>
      </div>

      {notice && (
        <p role="status" className="rounded-2xl bg-saffron/15 px-4 py-3 text-sm">
          {t(`manualNotice.${notice}`)}
        </p>
      )}
      {errorText && (
        <p role="alert" className="rounded-2xl bg-tomato/10 px-4 py-3 text-sm text-tomato">
          {errorText}
        </p>
      )}

      <button
        type="button"
        onClick={submit}
        disabled={busy || !name.trim() || !position}
        className="rounded-full bg-tomato py-3 font-semibold text-paper active:bg-tomato-dark disabled:opacity-50"
      >
        {busy ? "…" : t("manualSubmit")}
      </button>
      <button type="button" onClick={onCancel} className="py-2 text-sm text-ink-soft">
        ← {t("manualBack")}
      </button>
    </div>
  );
}
