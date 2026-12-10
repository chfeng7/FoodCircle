/**
 * (app) 文件夹里的所有页面都"只有成员能看"。
 * 括号文件夹名不会出现在网址里：(app)/settings/page.tsx → /settings
 */
import Link from "next/link";
import { Avatar } from "@/components/Avatar";
import { getTranslations } from "next-intl/server";
import { requireMember } from "@/lib/auth";
import { MapsProvider } from "@/components/maps/MapsProvider";
import { hasSupabaseEnv } from "@/lib/env";
import { mapsClientConfig } from "@/lib/maps-server";

export default async function MemberLayout({ children }: { children: React.ReactNode }) {
  // 还没配置 .env.local 时给出提示，而不是报错页面
  if (!hasSupabaseEnv()) {
    const t = await getTranslations("setup");
    return (
      <main className="mx-auto flex min-h-dvh max-w-md items-center px-4 text-center">
        <p>⚠️ {t("supabaseMissing")}</p>
      </main>
    );
  }

  const [{ profile }, t] = await Promise.all([requireMember(), getTranslations("memberNav")]);

  return (
    // MapsProvider：整个会员区只加载一次地图脚本（高德或 Google；没配置 key 时不加载）
    <MapsProvider {...mapsClientConfig()}>
      <div className="mx-auto flex min-h-dvh max-w-md flex-col">
        <header className="sticky top-0 z-10 flex items-center justify-between bg-cream/90 px-4 py-3 backdrop-blur">
          <Link href="/" className="text-lg font-bold">
            🍜 FoodCircle
          </Link>
          <nav aria-label={t("label")} className="flex items-center gap-3 rounded-full bg-paper py-1 pr-1 pl-3 text-sm font-semibold shadow-sm shadow-ink/20">
            <Link href="/wishlist" className="py-2 hover:underline">{t("wishlist")}</Link>
            <Link href={`/u/${profile.id}`} className="py-2 hover:underline">{t("profile")}</Link>
            <Link href="/settings" aria-label={t("settings")} title={t("settings")}>
              <Avatar src={profile.avatar_url} name={profile.nickname} size={36} />
            </Link>
          </nav>
        </header>
        <div className="flex flex-1 flex-col px-4 pb-safe">{children}</div>
      </div>
    </MapsProvider>
  );
}
