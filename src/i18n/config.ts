/**
 * 多语言基础配置。
 * 语言不放在网址里（不是 /en/xxx），而是存在 cookie 中：
 * 用户在设置里切换后，整个网站都换语言，分享出去的链接也不受影响。
 */
export const locales = ["zh", "en"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "zh";

/** 保存用户语言选择的 cookie 名 */
export const LOCALE_COOKIE = "NEXT_LOCALE";

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (locales as readonly string[]).includes(value);
}
