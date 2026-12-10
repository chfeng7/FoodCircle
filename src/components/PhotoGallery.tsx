"use client";

/**
 * 照片：小图排成一行（可以左右滑）或几列，点一下全屏看大图。
 * 全屏时：左右按钮 / 手机上左右滑 / 键盘 ← → 切换，Esc 或点黑色背景关闭。
 * 照片网址由页面提前换成有时效的签名网址传进来（照片在私有存储桶里）。
 */
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

export type GalleryPhoto = {
  url: string;
  /** 全屏时显示在下面的说明，例如"小王 · 2026-11-29" */
  caption?: string;
};

export function PhotoGallery({ photos, layout = "grid" }: { photos: GalleryPhoto[]; layout?: "strip" | "grid" }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (photos.length === 0) return null;

  const thumbs = photos.map((photo, i) => (
    <button
      key={photo.url}
      type="button"
      onClick={() => setOpenIndex(i)}
      className={`block overflow-hidden rounded-xl bg-line ${
        layout === "strip" ? "h-28 w-28 shrink-0" : "aspect-square w-full"
      }`}
    >
      {/* 签名网址每小时变化，用普通 img 即可（不经过 Next 图片优化） */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={photo.url} alt="" loading="lazy" className="h-full w-full object-cover" />
    </button>
  ));

  return (
    <>
      {layout === "strip" ? (
        <div className="-mx-4 flex gap-2 overflow-x-auto px-4 [scrollbar-width:none]">{thumbs}</div>
      ) : (
        <div className="grid grid-cols-3 gap-2">{thumbs}</div>
      )}
      {openIndex != null && (
        <Lightbox photos={photos} index={openIndex} onIndex={setOpenIndex} onClose={() => setOpenIndex(null)} />
      )}
    </>
  );
}

function Lightbox({
  photos,
  index,
  onIndex,
  onClose,
}: {
  photos: GalleryPhoto[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
}) {
  const t = useTranslations("restaurant");
  const count = photos.length;
  const photo = photos[index];
  const touchStartX = useRef<number | null>(null);

  // 回调放进 ref：键盘事件只需要注册一次
  const actions = useRef({ go: (_delta: number) => {}, close: onClose });
  useEffect(() => {
    actions.current = { go: (delta) => onIndex((index + delta + count) % count), close: onClose };
  });

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") actions.current.close();
      else if (e.key === "ArrowLeft") actions.current.go(-1);
      else if (e.key === "ArrowRight") actions.current.go(1);
    }
    window.addEventListener("keydown", onKey);
    // 打开大图时，后面的页面不跟着滚动
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, []);

  const go = (delta: number) => onIndex((index + delta + count) % count);

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col bg-black/95 text-white"
    >
      <div className="flex items-center justify-between px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 text-sm">
        <span>
          {index + 1} / {count}
        </span>
        <button type="button" onClick={onClose} aria-label={t("closePhoto")} className="p-2 text-xl leading-none">
          ✕
        </button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center px-2"
        onTouchStart={(e) => {
          touchStartX.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          const start = touchStartX.current;
          const end = e.changedTouches[0]?.clientX;
          touchStartX.current = null;
          if (start == null || end == null || count < 2) return;
          if (Math.abs(end - start) > 40) go(end < start ? 1 : -1); // 往左滑 = 下一张
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={photo.url}
          src={photo.url}
          alt=""
          onClick={(e) => e.stopPropagation()}
          className="max-h-full max-w-full rounded-lg object-contain"
        />
        {count > 1 && (
          <>
            <NavButton side="left" label={t("prevPhoto")} onClick={() => go(-1)} />
            <NavButton side="right" label={t("nextPhoto")} onClick={() => go(1)} />
          </>
        )}
      </div>

      <p className="min-h-10 px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))] text-center text-sm text-white/80">
        {photo.caption}
      </p>
    </div>
  );
}

function NavButton({ side, label, onClick }: { side: "left" | "right"; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`absolute top-1/2 -translate-y-1/2 rounded-full bg-white/15 px-3 py-2 text-2xl leading-none active:bg-white/30 ${
        side === "left" ? "left-2" : "right-2"
      }`}
    >
      {side === "left" ? "‹" : "›"}
    </button>
  );
}
