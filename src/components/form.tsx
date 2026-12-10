/**
 * 表单里常用的小组件，保证全站输入框风格一致、在手机上够大好点。
 */
import type { CountryOption } from "@/lib/countries";

export const inputClass =
  "w-full rounded-2xl border border-line bg-paper px-4 py-3 text-base outline-none focus:border-tomato";
// 注意：text-base（16px）不能改小，iPhone 上小于 16px 的输入框会自动放大页面

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-ink-soft">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-ink-soft">{hint}</span>}
    </label>
  );
}

export function CountrySelect({
  name,
  defaultValue,
  options,
  placeholder,
}: {
  name: string;
  defaultValue?: string | null;
  options: { common: CountryOption[]; others: CountryOption[] };
  placeholder: string;
}) {
  return (
    <select name={name} defaultValue={defaultValue ?? ""} className={inputClass}>
      <option value="">{placeholder}</option>
      {/* 常用国家在前，分隔线后是其他国家 */}
      {options.common.map((c) => (
        <option key={c.code} value={c.code}>
          {c.name}
        </option>
      ))}
      <option disabled>──────────</option>
      {options.others.map((c) => (
        <option key={c.code} value={c.code}>
          {c.name}
        </option>
      ))}
    </select>
  );
}

export function SubmitButton({ pending, children }: { pending: boolean; children: React.ReactNode }) {
  return (
    <button
      type="submit"
      disabled={pending}
      className="w-full rounded-full bg-tomato py-4 text-lg font-semibold text-paper active:bg-tomato-dark disabled:opacity-60"
    >
      {children}
    </button>
  );
}
