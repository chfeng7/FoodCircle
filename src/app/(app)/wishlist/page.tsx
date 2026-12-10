import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { requireMember } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import type { Restaurant } from "@/lib/types";
import { RemoveWishlistButton } from "./RemoveWishlistButton";

type WishlistEntry = {
  restaurant_id: string;
  restaurants: Pick<Restaurant, "name" | "formatted_address" | "city_name">;
};

const PAGE_SIZE = 25;

export default async function WishlistPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { user } = await requireMember();
  const requestedPage = Number((await searchParams).page);
  const page = Number.isSafeInteger(requestedPage * PAGE_SIZE) && requestedPage >= 1 && Number.isInteger(requestedPage) ? requestedPage : 1;
  const start = (page - 1) * PAGE_SIZE;
  const t = await getTranslations("wishlistPage");
  const supabase = await createClient();
  const { data: entries, error } = await supabase
    .from("wishlists")
    .select("restaurant_id, restaurants!inner(name, formatted_address, city_name)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .order("restaurant_id")
    .range(start, start + PAGE_SIZE)
    .overrideTypes<WishlistEntry[], { merge: false }>();

  if (error) console.error("[WishlistPage]", error.code, error.message);
  if (page > 1 && (!error || error.code === "PGRST103") && !entries?.length) redirect("/wishlist");

  return (
    <main className="flex flex-1 flex-col gap-4 pt-4 pb-8">
      <Link href="/" className="self-start text-sm font-medium text-ink-soft hover:underline">
        <span aria-hidden="true">‹ </span>{t("backToMap")}
      </Link>
      <h1 className="text-2xl font-bold">{t("title")}</h1>
      {error ? (
        <p role="alert" className="rounded-card border border-line bg-paper p-4 text-sm text-tomato-dark">
          {t("loadError")}
        </p>
      ) : entries?.length ? (
        <ul className="space-y-3">
          {entries.slice(0, PAGE_SIZE).map(({ restaurant_id, restaurants }) => {
            const location = restaurants.formatted_address || restaurants.city_name;
            return (
              <li key={restaurant_id} className="flex items-start gap-3 rounded-card border border-line bg-paper px-4 py-3">
                <Link href={`/r/${restaurant_id}`} className="min-w-0 flex-1 self-center hover:underline">
                  <span className="block font-semibold wrap-break-word">{restaurants.name}</span>
                  {location && <span className="block text-sm wrap-break-word text-ink-soft">{location}</span>}
                </Link>
                <RemoveWishlistButton restaurantId={restaurant_id} restaurantName={restaurants.name} />
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-card border border-line bg-paper px-4 py-8 text-center">
          <span className="text-2xl text-tomato-dark" aria-hidden="true">☆</span>
          <p className="font-semibold">{t("empty")}</p>
          <Link href="/add" className="rounded-full bg-tomato-dark px-4 py-2 text-sm font-semibold text-white">
            {t("findRestaurant")}
          </Link>
        </div>
      )}
      {!error && (page > 1 || (entries?.length ?? 0) > PAGE_SIZE) && (
        <nav aria-label={t("pagination")} className="flex justify-between gap-4 text-sm font-semibold text-tomato-dark">
          {page > 1 && <Link href={page === 2 ? "/wishlist" : `/wishlist?page=${page - 1}`}>{t("previous")}</Link>}
          {(entries?.length ?? 0) > PAGE_SIZE && <Link className="ml-auto" href={`/wishlist?page=${page + 1}`}>{t("next")}</Link>}
        </nav>
      )}
    </main>
  );
}
