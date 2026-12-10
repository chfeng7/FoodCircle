/**
 * 一条评价的卡片（餐厅页用）：头像、昵称（好友有标记）、分数、标签、评论、点了什么、照片。
 * 照片是私有的，网址由餐厅页提前换成有时效的签名网址传进来；点照片可以全屏看大图。
 */
import { getTranslations } from "next-intl/server";
import { Avatar } from "@/components/Avatar";
import { type GalleryPhoto, PhotoGallery } from "@/components/PhotoGallery";
import {
  BUCKET_EMOJI,
  type Bucket,
  DISH_VERDICT_EMOJI,
  type DishVerdict,
  formatScore,
  priceLabel,
  type Verdict,
  type WouldReturn,
} from "@/lib/review";

export type ReviewCardData = {
  id: string;
  userId: string;
  author: { nickname: string; avatar_url: string | null } | null;
  bucket: Bucket | null;
  score: number | null;
  rank: number | null;
  wouldReturn: WouldReturn | null;
  verdict: Verdict | null;
  priceTier: number | null;
  comment: string | null;
  visitedOn: string;
  dishes: { name: string; verdict: DishVerdict }[];
  photos: GalleryPhoto[];
};

export async function ReviewCard({
  review,
  mine = false,
}: {
  review: ReviewCardData;
  mine?: boolean;
}) {
  const t = await getTranslations("review");
  const tags = [
    review.verdict ? t(`verdictOptions.${review.verdict}`) : null,
    review.wouldReturn ? t(`wouldReturnShort.${review.wouldReturn}`) : null,
    priceLabel(review.priceTier) || null,
  ].filter(Boolean);

  return (
    <article className="rounded-[var(--radius-card)] border border-line bg-paper p-4">
      <header className="flex items-center gap-3">
        <Avatar src={review.author?.avatar_url} name={review.author?.nickname} size={36} />
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 font-semibold">{mine ? t("me") : t("anonymous")}
          </p>
          <p className="text-xs text-ink-soft">{review.visitedOn}</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold text-tomato">
            {review.bucket && <span aria-hidden>{BUCKET_EMOJI[review.bucket]} </span>}
            {formatScore(review.score)}
          </p>
          {mine && review.rank != null && <p className="text-xs text-ink-soft">{t("myRank", { rank: review.rank })}</p>}
        </div>
      </header>

      {tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {tags.map((tag) => (
            <span key={tag} className="rounded-full bg-cream px-3 py-1 text-sm">
              {tag}
            </span>
          ))}
        </div>
      )}

      {review.comment && <p className="mt-3 text-[15px] leading-relaxed whitespace-pre-line">{review.comment}</p>}

      {review.dishes.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-2">
          {review.dishes.map((d) => (
            <li key={d.name} className="rounded-full border border-line px-3 py-1 text-sm">
              {DISH_VERDICT_EMOJI[d.verdict]} {d.name}
            </li>
          ))}
        </ul>
      )}

      {review.photos.length > 0 && (
        <div className="mt-3">
          <PhotoGallery photos={review.photos} />
        </div>
      )}
    </article>
  );
}
