"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Field, inputClass, SubmitButton } from "@/components/form";
import type { Profile } from "@/lib/types";
import { updateProfile } from "./actions";

export function ProfileForm({ profile }: { profile: Profile }) {
  const t = useTranslations("profile");
  const tl = useTranslations("language");
  const [state, formAction, pending] = useActionState(updateProfile, undefined);

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <Field label={t("nickname")}>
        <input
          name="nickname"
          required
          maxLength={30}
          defaultValue={profile.nickname}
          className={inputClass}
        />
      </Field>

      <Field label={tl("label")}>
        <select name="locale" defaultValue={profile.locale} className={inputClass}>
          <option value="zh">{tl("zh")}</option>
          <option value="en">{tl("en")}</option>
        </select>
      </Field>

      {state?.error && (
        <p role="alert" className="text-sm text-tomato">
          {t(`errors.${state.error}`)}
        </p>
      )}
      {state?.ok && <p className="text-sm text-basil">✓ {t("saved")}</p>}

      <SubmitButton pending={pending}>{pending ? t("saving") : t("save")}</SubmitButton>
    </form>
  );
}
