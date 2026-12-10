/**
 * next-intl 在每次请求时调用这里，决定"这次用哪种语言、加载哪份翻译"。
 * 优先级：cookie 中保存的选择 → 默认中文。
 * （模块 2 之后，登录用户的 profiles.locale 会同步写入这个 cookie。）
 */
import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { defaultLocale, isLocale, LOCALE_COOKIE } from "./config";

export default getRequestConfig(async () => {
  const store = await cookies();
  const saved = store.get(LOCALE_COOKIE)?.value;
  const locale = isLocale(saved) ? saved : defaultLocale;

  return {
    locale,
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
