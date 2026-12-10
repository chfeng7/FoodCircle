// Location providers store region codes separately, including for SARs and Taiwan.
export const DISCOVERY_REGIONS = ["CN", "HK", "MO", "TW"];
export const CHINA_VIEW = { center: { lat: 35, lng: 105 }, zoom: 4 };

export function inDiscoveryRegion(code: string | null | undefined) {
  return DISCOVERY_REGIONS.includes(code?.trim().toUpperCase() ?? "");
}
