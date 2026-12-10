/**
 * 根布局：所有页面都包在这里面。
 * 负责：<html lang>、全局样式、把翻译文本提供给所有组件。
 */
import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("app");
  return {
    title: t("name"),
    description: t("tagline"),
    // 让用户"添加到主屏幕"后像 App 一样全屏打开
    appleWebApp: { capable: true, title: t("name"), statusBarStyle: "default" },
  };
}

// 手机视口设置：禁止缩放导致的布局跳动；主题色用于手机浏览器顶栏
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#fdf8f3",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();

  return (
    <html lang={locale === "zh" ? "zh-CN" : "en"}>
      <body className="min-h-dvh antialiased">
        {/* 让浏览器端组件也能用 useTranslations() */}
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
