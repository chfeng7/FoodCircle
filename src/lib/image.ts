/**
 * 上传前在浏览器里压缩图片（转成 WebP、缩小尺寸），
 * 手机拍的 5MB 照片通常会变成 200–400KB，上传快、省流量、省存储。
 * 只能在浏览器端（"use client" 组件）中调用。
 */
import imageCompression from "browser-image-compression";

export const IMAGE_PRESETS = {
  avatar: { maxWidthOrHeight: 512, maxSizeMB: 0.2 },
  reviewPhoto: { maxWidthOrHeight: 1600, maxSizeMB: 0.4 },
  menu: { maxWidthOrHeight: 2400, maxSizeMB: 0.75 },
} as const;

export async function compressImage(
  file: File,
  preset: (typeof IMAGE_PRESETS)[keyof typeof IMAGE_PRESETS],
): Promise<File> {
  return imageCompression(file, {
    ...preset,
    fileType: "image/webp",
    initialQuality: 0.82,
    useWebWorker: true,
  });
}
