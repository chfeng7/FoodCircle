import { useTranslations } from "next-intl";
import type { DishTaste, SharedMenuItem, TasteKind } from "@/lib/scoring-v1";

export function DishTasteOptions({ item, kind, value, published, disabled, onChange }: {
  item: SharedMenuItem;
  kind: TasteKind;
  value?: DishTaste;
  published: boolean;
  disabled: boolean;
  onChange: (answer: DishTaste) => void;
}) {
  const t = useTranslations("dishTaste");
  const groups: { field: "intensity" | "fit"; label: string; options: string[]; first: number }[] = [];
  if (kind === "spicy") groups.push({
    field: "intensity", label: t("heat"), first: 0, options: [t("none"), t("mild"), t("medium"), t("hot")],
  });
  groups.push({
    field: "fit", label: kind === "sweet" ? t("sweetness") : kind === "seasoning" ? t("seasoning") : t("forMe"), first: -1,
    options: kind === "seasoning" ? [t("light"), t("right"), t("strong")] :
      [kind === "sweet" ? t("sweeter") : t("spicier"), t("right"), kind === "sweet" ? t("tooSweet") : t("tooHot")],
  });
  return groups.map(({ field, label, options, first }) => {
    const selected = value?.[field];
    if (published) return selected == null ? null : <p key={field} className="text-xs text-ink-soft">{label} · {options[selected - first]}</p>;
    return <div key={field} role="group" aria-label={item.name + " · " + label} className="mb-1 flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs font-medium text-ink-soft">{label}</span>
      {options.map((option, index) => {
        const level = first + index;
        return <button key={level} type="button" disabled={disabled} aria-pressed={selected === level}
          className="min-h-8 rounded-full border border-line px-2.5 text-xs aria-pressed:border-tomato aria-pressed:bg-tomato/10"
          onClick={() => onChange({ itemId: item.id, kind, fit: null, intensity: null, ...value,
            [field]: selected === level ? null : level })}>{option}</button>;
      })}
    </div>;
  });
}
