"use client";

import { useRef, useState } from "react";
import { CENTERED, MAX_ZOOM, type PhotoFocus } from "@/lib/bundles";

/** How the storefront sits a photo in its box. Keep in step with its focusStyle. */
export const focusStyle = (f: PhotoFocus) => ({
  objectPosition: `${f.x}% ${f.y}%`,
  transform: `scale(${f.zoom})`,
  transformOrigin: `${f.x}% ${f.y}%`,
});

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const round = (n: number) => Math.round(n * 10) / 10;

/**
 * A photo in the shape of its panel: drag to position, slide to zoom. Arrow
 * keys nudge it. `overlay` is drawn on top, as it is on the page.
 */
export default function PhotoFramer({
  url,
  focus,
  aspect,
  label,
  onChange,
  overlay,
}: {
  url: string;
  focus: PhotoFocus;
  /** Width over height. */
  aspect: number;
  label: string;
  onChange: (f: PhotoFocus) => void;
  overlay?: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const from = useRef<{ px: number; py: number; f: PhotoFocus } | null>(null);
  const [live, setLive] = useState<PhotoFocus | null>(null);
  const shown = live ?? focus;

  /** How much of the photo is out of the box each way, in pixels. */
  const spare = (zoom: number) => {
    const b = box.current?.getBoundingClientRect();
    const i = img.current;
    if (!b || !i?.naturalWidth) return { x: 0, y: 0 };
    const s = Math.max(b.width / i.naturalWidth, b.height / i.naturalHeight) * zoom;
    return { x: i.naturalWidth * s - b.width, y: i.naturalHeight * s - b.height };
  };
  const moved = (f: PhotoFocus, dx: number, dy: number): PhotoFocus => {
    const room = spare(f.zoom);
    return {
      x: room.x > 1 ? round(clamp(f.x - (dx / room.x) * 100, 0, 100)) : f.x,
      y: room.y > 1 ? round(clamp(f.y - (dy / room.y) * 100, 0, 100)) : f.y,
      zoom: f.zoom,
    };
  };
  const centered = shown.x === CENTERED.x && shown.y === CENTERED.y && shown.zoom === 1;

  return (
    <div className="space-y-2">
      <div
        ref={box}
        role="group"
        tabIndex={0}
        aria-label={`Position of ${label}. Use the arrow keys to move it.`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          from.current = { px: e.clientX, py: e.clientY, f: focus };
        }}
        onPointerMove={(e) => {
          if (from.current) setLive(moved(from.current.f, e.clientX - from.current.px, e.clientY - from.current.py));
        }}
        onPointerUp={() => {
          from.current = null;
          if (live) onChange(live);
          setLive(null);
        }}
        onPointerCancel={() => {
          from.current = null;
          setLive(null);
        }}
        onKeyDown={(e) => {
          const d = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
          if (!d) return;
          e.preventDefault();
          onChange(moved(focus, d[0], d[1]));
        }}
        className="relative w-full cursor-grab touch-none select-none overflow-hidden rounded-xl bg-surface-sunken active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-brand-400"
        style={{ aspectRatio: String(aspect) }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={img} src={url} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover" style={focusStyle(shown)} />
        {overlay}
      </div>
      <div className="flex items-center gap-3">
        <span className="text-xs text-ink-muted">Zoom</span>
        <input
          type="range"
          min={1}
          max={MAX_ZOOM}
          step={0.05}
          value={shown.zoom}
          aria-label={`Zoom of ${label}`}
          onChange={(e) => onChange({ ...focus, zoom: Number(e.target.value) })}
          className="min-w-0 flex-1 accent-brand-700"
        />
        <button type="button" disabled={centered} onClick={() => onChange(CENTERED)} className="text-xs text-ink-muted underline underline-offset-2 hover:text-ink disabled:opacity-40">
          Center
        </button>
      </div>
    </div>
  );
}
