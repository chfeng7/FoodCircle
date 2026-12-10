/**
 * 圆形头像。没有图片时显示昵称首字。
 * 用普通 <img> 而不是 next/image，因为头像可能来自 Google、Supabase 等不同域名。
 */
type Props = {
  src?: string | null;
  name?: string | null;
  size?: number; // 像素
  className?: string;
};

export function Avatar({ src, name, size = 40, className = "" }: Props) {
  const initial = (name ?? "?").trim().charAt(0).toUpperCase() || "?";
  const style = { width: size, height: size };

  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={name ?? ""}
        style={style}
        referrerPolicy="no-referrer" // Google 头像需要这个才能显示
        className={`shrink-0 rounded-full object-cover bg-line ${className}`}
      />
    );
  }

  return (
    <span
      style={{ ...style, fontSize: size * 0.42 }}
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-saffron font-bold text-paper ${className}`}
      aria-hidden
    >
      {initial}
    </span>
  );
}
