"use client";

/**
 * 点击头像 → 选择照片 → 浏览器压缩 → 上传到 Supabase Storage（avatars 桶）→ 保存网址。
 */
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Avatar } from "@/components/Avatar";
import { compressImage, IMAGE_PRESETS } from "@/lib/image";
import { createClient } from "@/lib/supabase/client";
import { updateAvatar } from "./actions";

export function AvatarUploader({
  userId,
  avatarUrl,
  nickname,
}: {
  userId: string;
  avatarUrl: string | null;
  nickname: string;
}) {
  const t = useTranslations("profile");
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState(avatarUrl);
  const [status, setStatus] = useState<"idle" | "uploading" | "error">("idle");

  async function onFile(file: File | undefined) {
    if (!file) return;
    setStatus("uploading");
    try {
      const compressed = await compressImage(file, IMAGE_PRESETS.avatar);
      const supabase = createClient();
      // 路径第一段必须是自己的用户 id（数据库存储策略要求）
      const path = `${userId}/avatar-${Date.now()}.webp`;
      const { error } = await supabase.storage
        .from("avatars")
        .upload(path, compressed, { contentType: "image/webp" });
      if (error) throw error;

      const { data } = supabase.storage.from("avatars").getPublicUrl(path);
      await updateAvatar(data.publicUrl);
      setPreview(data.publicUrl);
      setStatus("idle");
    } catch (e) {
      console.error(e);
      setStatus("error");
    }
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        disabled={status === "uploading"}
        className="relative rounded-full"
        aria-label={t("changeAvatar")}
      >
        <Avatar src={preview} name={nickname} size={88} />
        <span className="absolute right-0 bottom-0 rounded-full bg-ink px-2 py-0.5 text-xs text-cream">
          {status === "uploading" ? "…" : "📷"}
        </span>
      </button>
      <span className="text-xs text-ink-soft">
        {status === "error" ? t("avatarError") : t("changeAvatar")}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => onFile(e.target.files?.[0])}
      />
    </div>
  );
}
