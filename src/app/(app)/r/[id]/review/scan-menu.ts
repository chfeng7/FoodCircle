"use server";

import { getCurrentProfile } from "@/lib/auth";
import { recognizeMenuImage, type MenuDish } from "@/lib/menu-recognition";
import { createClient } from "@/lib/supabase/server";

const inProgress = new Set<string>();
type ScanResult = { dishes: MenuDish[] } | { error: "member" | "key" | "image" | "balance" | "busy" | "failed" };

export async function scanMenu(form: FormData): Promise<ScanResult> {
  const profile = await getCurrentProfile();
  if (!profile) return { error: "member" };
  const key = process.env.DEEPSEEK_API_KEY?.trim();
  if (!key) return { error: "key" };
  const file = form.get("image");
  if (!(file instanceof File) || file.size < 12 || file.size > 800_000) return { error: "image" };
  const image = Buffer.from(await file.arrayBuffer());
  if (image.toString("ascii", 0, 4) !== "RIFF" || image.toString("ascii", 8, 12) !== "WEBP") return { error: "image" };
  if (inProgress.has(profile.id)) return { error: "busy" };
  inProgress.add(profile.id);
  try {
    const db = await createClient();
    const [categories, cuisines] = await Promise.all([
      db.from("food_categories").select("id, name_zh"),
      db.from("cuisines").select("id, name_zh"),
    ]);
    if (categories.error || cuisines.error) return { error: "failed" };
    return { dishes: await recognizeMenuImage(key, image, categories.data, cuisines.data) };
  } catch (e) {
    const reason = e instanceof Error ? e.message : "";
    return { error: reason === "key" || reason === "balance" || reason === "busy" ? reason : "failed" };
  } finally {
    inProgress.delete(profile.id);
  }
}
