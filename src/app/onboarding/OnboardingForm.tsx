"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";
import { Avatar } from "@/components/Avatar";
import { Field, inputClass, SubmitButton } from "@/components/form";
import { completeOnboarding } from "./actions";

type Props = {
  defaultNickname: string;
  avatarUrl: string | null;
  inviteCode: string | null; // 从邀请链接带来的码；没有时显示输入框
};

export function OnboardingForm({ defaultNickname, avatarUrl, inviteCode }: Props) {
  const t = useTranslations("onboarding");
  const tp = useTranslations("profile");
  // useActionState：提交表单 → 调用服务端函数 → 拿到返回的错误信息
  const [state, formAction, pending] = useActionState(completeOnboarding, undefined);

  return (
    <form action={formAction} className="flex flex-1 flex-col gap-5">
      <div className="flex flex-col items-center gap-2">
        <Avatar src={avatarUrl} name={defaultNickname} size={80} />
        <span className="text-xs text-ink-soft">{t("avatarHint")}</span>
        <input type="hidden" name="avatar_url" value={avatarUrl ?? ""} />
      </div>

      <Field label={tp("nickname")}>
        <input
          name="nickname"
          required
          maxLength={30}
          defaultValue={defaultNickname}
          className={inputClass}
          autoComplete="nickname"
        />
      </Field>

      {inviteCode ? (
        <input type="hidden" name="invite_code" value={inviteCode} />
      ) : (
        <Field label={t("inviteCode")} hint={t("inviteCodeHint")}>
          <input
            name="invite_code"
            maxLength={16}
            autoCapitalize="characters"
            className={`${inputClass} uppercase tracking-widest`}
          />
        </Field>
      )}

      {state?.error && (
        <p role="alert" className="rounded-2xl bg-tomato/10 px-4 py-3 text-sm text-tomato">
          {t(`errors.${state.error}`)}
        </p>
      )}

      <div className="mt-auto">
        <SubmitButton pending={pending}>{pending ? t("submitting") : t("submit")}</SubmitButton>
      </div>
    </form>
  );
}
