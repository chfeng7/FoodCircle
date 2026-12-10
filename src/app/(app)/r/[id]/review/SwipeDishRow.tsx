import { useRef, useState, type ReactNode } from "react";

export function SwipeDishRow({ children, name, disabled, onRemove, onDecrease, deleteLabel, deleteText }: {
  children: ReactNode; name: string; disabled: boolean; onRemove: () => void; deleteLabel: string; deleteText: string;
  onDecrease?: (settled: Promise<unknown>) => void;
}) {
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState(0);
  const face = useRef<HTMLDivElement>(null);
  const swiped = useRef(false);
  function slide(right: boolean, offset = 0) {
    setOpen(right);
    setDrag(0);
    if (right || !onDecrease) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const animation = !reduced && face.current?.animate([
      { transform: "translateX(" + (offset || -40) + "px)" },
      { transform: "translateX(0)" },
    ], { duration: 210, easing: "cubic-bezier(.2,.8,.2,1)" });
    onDecrease(animation ? animation.finished.catch(() => undefined) : Promise.resolve());
  }
  return <li className="relative overflow-hidden" tabIndex={disabled ? undefined : 0} aria-label={name}
    aria-keyshortcuts="ArrowRight ArrowLeft Escape" onKeyDown={e => {
      if (disabled || (e.target !== e.currentTarget && e.key !== "Escape")) return;
      if (["ArrowRight", "ArrowLeft", "Escape"].includes(e.key)) {
        e.preventDefault();
        if (e.key === "Escape") setOpen(false);
        else slide(e.key === "ArrowRight");
      }
    }}
    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
    {open && <button type="button" disabled={disabled} aria-label={deleteLabel} onClick={onRemove}
      className="absolute inset-y-0 left-0 w-16 rounded-lg bg-tomato-dark text-sm font-semibold text-white">{deleteText}</button>}
    {drag < 0 && <span aria-hidden="true" className="absolute inset-y-0 right-2 grid place-items-center text-sm font-bold text-tomato-dark">−1</span>}
    <div ref={face} className="relative touch-pan-y select-none bg-paper py-2 transition-transform motion-reduce:transition-none"
      style={{ transform: "translateX(" + ((open ? 64 : 0) + drag) + "px)", transitionDuration: drag ? "0ms" : undefined }}
      onPointerMove={e => {
        const origin = start.current;
        if (!origin || origin.id !== e.pointerId || disabled) return;
        const dx = e.clientX - origin.x;
        const horizontal = Math.abs(dx) > 1.4 * Math.abs(e.clientY - origin.y);
        setDrag(horizontal && dx < -5 && onDecrease ? Math.max(-56, dx) : 0);
      }}
      onPointerDown={e => {
        if (disabled || !e.isPrimary || e.button !== 0) return;
        swiped.current = false;
        start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
        (e.target as Element).setPointerCapture(e.pointerId);
      }}
      onPointerCancel={() => { start.current = null; setDrag(0); }}
      onPointerUp={e => {
        const origin = start.current;
        start.current = null;
        setDrag(0);
        if (!origin || origin.id !== e.pointerId || disabled) return;
        const dx = e.clientX - origin.x;
        if (Math.abs(dx) >= 35 && Math.abs(dx) > 1.4 * Math.abs(e.clientY - origin.y)) {
          swiped.current = true;
          slide(dx > 0, (open ? 64 : 0) + Math.max(-56, dx));
        }
      }}
      onClickCapture={e => {
        if (swiped.current && e.detail > 0) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}>{children}</div>
  </li>;
}
