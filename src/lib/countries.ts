/**
 * 国家列表（ISO 两位代码）。常用的排在前面，名称由浏览器/Node 内置的
 * Intl.DisplayNames 按当前语言自动翻译，不需要自己维护中英文名。
 */
const COMMON = ["US", "CA", "AU", "CN", "HK", "TW", "SG", "GB", "JP", "KR", "NZ"];
const OTHERS = [
  "AE", "AR", "AT", "BE", "BR", "CH", "CL", "DE", "DK", "ES", "FI", "FR", "ID", "IE", "IN",
  "IT", "MO", "MX", "MY", "NL", "NO", "PH", "PL", "PT", "SE", "TH", "TR", "VN", "ZA",
];

export type CountryOption = { code: string; name: string };

export function getCountryOptions(locale: string): { common: CountryOption[]; others: CountryOption[] } {
  const names = new Intl.DisplayNames([locale === "zh" ? "zh-CN" : "en"], { type: "region" });
  const toOption = (code: string) => ({ code, name: names.of(code) ?? code });
  const others = OTHERS.map(toOption).sort((a, b) => a.name.localeCompare(b.name, locale));
  return { common: COMMON.map(toOption), others };
}

export function isCountryCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z]{2}$/.test(value);
}
