import { requireMember } from "@/lib/auth";
import { DISCOVERY_REGIONS } from "@/lib/discovery-region";
import { createClient } from "@/lib/supabase/server";
import type { RestaurantPin } from "@/lib/types";
import { FoodMap } from "./FoodMap";

export default async function HomePage({ searchParams }: { searchParams: Promise<{ search?: string }> }) {
  await requireMember();
  const supabase = await createClient();
  // Paginate by primary key: PostgREST caps a response even when .limit() asks for more.
  const pins: RestaurantPin[] = [];
  let view = "restaurant_discovery_pins";
  let after: string | undefined;
  while (true) {
    let query = supabase.from(view).select("*").in("country_code", DISCOVERY_REGIONS).order("id").limit(500);
    if (after) query = query.gt("id", after);
    const { data, error } = await query;
    if (!after && view === "restaurant_discovery_pins" && (error?.code === "PGRST205" || error?.code === "42P01")) {
      view = "restaurant_pins";
      continue;
    }
    if (error) throw new Error("Could not load restaurant map", { cause: error });
    if (!data.length) break;
    pins.push(...data as RestaurantPin[]);
    after = data[data.length - 1].id;
  }
  return <main className="flex flex-1 flex-col"><FoodMap pins={pins} focusSearch={(await searchParams).search === "1"} /></main>;
}
