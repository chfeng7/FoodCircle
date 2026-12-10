"use client";

/**
 * 评价照片：选图 → 在浏览器里压缩成 WebP → 直接上传到 Supabase Storage（私有桶 review-photos）。
 *   旧评价用 {你的id}/{评价id}/{随机id}.webp，新餐评用 meals/{评价id}/{随机id}.webp。
 * 点"发布"时，服务器才把照片登记到这条评价上。
 * 还没发布就删掉的新照片，会立刻从存储里删除，不留垃圾文件。
 */
import { useTranslations } from "next-intl";
import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { compressImage, IMAGE_PRESETS } from "@/lib/image";
import { MAX_PHOTOS, PHOTO_BUCKET } from "@/lib/review";
import { createClient } from "@/lib/supabase/client";

export type PickedPhoto = {
  path: string;
  url: string; // 用来预览：新照片是本地网址，已保存的是签名网址
  width: number | null;
  height: number | null;
  fresh: boolean; // true = 这次新传的（还没登记到评价上）
};

export function PhotoPicker({
  userId,
  reviewId,
  photos,
  setPhotos,
  onBusyChange,
  meal = false,
}: {
  userId: string;
  reviewId: string;
  photos: PickedPhoto[];
  setPhotos: Dispatch<SetStateAction<PickedPhoto[]>>;
  onBusyChange: (busy: boolean) => void;
  meal?: boolean;
}) {
  const t = useTranslations("review");
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(0); // 正在上传的张数
  const [failed, setFailed] = useState(false);

  useEffect(() => onBusyChange(busy > 0), [busy, onBusyChange]);

  async function upload(file: File): Promise<PickedPhoto> {
    const compressed = await compressImage(file, IMAGE_PRESETS.reviewPhoto);
    const size = await measure(compressed);
    const path = `${meal ? "meals" : userId}/${reviewId}/${crypto.randomUUID()}.webp`;
    const { error } = await createClient()
      .storage.from(PHOTO_BUCKET)
      .upload(path, compressed, { contentType: "image/webp" });
    if (error) throw error;
    return { path, url: URL.createObjectURL(compressed), ...size, fresh: true };
  }

  function onFiles(list: FileList | null) {
    if (!list) return;
    const slots = Math.max(0, MAX_PHOTOS - photos.length - busy);
    setFailed(false);
    for (const file of [...list].slice(0, slots)) {
      setBusy((n) => n + 1);
      upload(file)
        .then((p) => setPhotos((prev) => [...prev, p]))
        .catch((err) => {
          console.error("[PhotoPicker]", err);
          setFailed(true);
        })
        .finally(() => setBusy((n) => n - 1));
    }
    if (inputRef.current) inputRef.current.value = ""; // 允许再次选同一张
  }

  function remove(photo: PickedPhoto) {
    setPhotos((prev) => prev.filter((p) => p.path !== photo.path));
    if (photo.fresh) {
      URL.revokeObjectURL(photo.url);
      void createClient().storage.from(PHOTO_BUCKET).remove([photo.path]);
    }
  }

  return (
    <div>
      <div className="grid grid-cols-3 gap-2">
        {photos.map((p) => (
          <div key={p.path} className="relative aspect-square overflow-hidden rounded-xl bg-line">
            {p.url && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.url} alt="" className="h-full w-full object-cover" />
            )}
            <button
              type="button"
              onClick={() => remove(p)}
              aria-label={t("removePhoto")}
              className="absolute top-1 right-1 flex h-7 w-7 items-center justify-center rounded-full bg-ink/70 text-paper"
            >
              ×
            </button>
          </div>
        ))}
        {Array.from({ length: busy }, (_, i) => (
          <div
            key={`uploading-${i}`}
            className="flex aspect-square animate-pulse items-center justify-center rounded-xl bg-line text-xs text-ink-soft"
          >
            {t("uploading")}
          </div>
        ))}
        {photos.length + busy < MAX_PHOTOS && (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="flex aspect-square flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-line text-ink-soft active:bg-cream"
          >
            <span className="text-2xl" aria-hidden>
              📷
            </span>
            <span className="text-xs">{t("addPhotos")}</span>
          </button>
        )}
      </div>
      {failed && <p role="alert" className="mt-2 text-xs text-tomato">{t("photoError")}</p>}
      {!failed && !meal && <p className="mt-2 text-xs text-ink-soft">{t("photoLimit", { max: MAX_PHOTOS })}</p>}
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => onFiles(e.target.files)}
      />
    </div>
  );
}

/** 读出图片宽高（显示照片时用来预留位置）；读不出来就留空 */
async function measure(file: Blob): Promise<{ width: number | null; height: number | null }> {
  try {
    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return { width: null, height: null };
  }
}
