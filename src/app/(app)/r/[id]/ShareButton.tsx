"use client";

/**
 * 分享这家店：手机上弹出系统的分享菜单（微信、短信……），不支持的浏览器就复制链接。
 * 只有成员才能打开链接（没登录会先去登录页），所以分享给圈外人也看不到内容。
 */
import { useTranslations } from "next-intl";
import { useState } from "react";

export function ShareButton({ title }: { title: string }) {
  const t = useTranslations("restaurant");
  const [copied, setCopied] = useState(false);

  async function share() {
    // 去掉 ?reviewed=1 之类的提示参数
    const url = `${window.location.origin}${window.location.pathname}`;
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 用户取消了分享，或浏览器不允许复制：什么都不做
    }
  }

  return (
    <button type="button" onClick={share}>
      {copied ? `✓ ${t("linkCopied")}` : `${t("share")} ↗`}
    </button>
  );
}
