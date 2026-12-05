"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, GripVertical, ImagePlus, Monitor, Plus, Smartphone, X } from "lucide-react";
import clsx from "clsx";
import MediaLibraryModal from "@/components/templates/MediaLibraryModal";
import {
  CENTERED,
  DEFAULT_LAYOUT,
  MAX_MOMENTS,
  isPhotoUrl,
  momentProblem,
  slotKey,
  type BundleMoment,
  type BundleSlot,
  type MomentsLayout,
} from "@/lib/bundles";
import { HEIGHT_LABEL } from "@/lib/bundleSets";
import { BUNDLE_INBOX } from "./BundlePhotos";
import PhotoFramer from "./PhotoFramer";
import { btnLine } from "./shared";

/** The panel's shape on the page, so the framing here matches it. Keep in step
 *  with the storefront's bundle-moments.tsx. */
const DESKTOP_HEIGHT = { short: 416, standard: 560, tall: 672 };
const PHONE_HEIGHT = { short: 416, standard: 512, tall: 600 };
export const panelAspect = (device: "desktop" | "phone", height: MomentsLayout["height"], count: number) => {
  if (device === "phone") return 315 / PHONE_HEIGHT[height];
  const width = count < 2 ? 1216 : (1216 - 8 * (count - 1)) * (3.6 / (3.6 + count - 1));
  return width / DESKTOP_HEIGHT[height];
};

const PIECE = "application/x-fmg-bundle-piece";
const MOMENT = "application/x-fmg-bundle-moment";

/**
 * The moments on a bundle's page: a title, a photo (positioned and zoomed, for
 * desktop and phone) and the pieces that belong to it. Drag pieces between
 * moments, and moments into order. One alone shows as a wide photo.
 */
export default function BundleMoments({
  moments,
  slots,
  layout: rawLayout,
  open,
  onOpen,
  onChange,
  onLayout,
}: {
  moments: BundleMoment[];
  slots: BundleSlot[];
  layout: MomentsLayout | null;
  /** The moment being worked on. */
  open: number;
  onOpen: (i: number) => void;
  onChange: (moments: BundleMoment[]) => void;
  onLayout: (layout: MomentsLayout) => void;
}) {
  const layout = rawLayout ?? DEFAULT_LAYOUT;
  const [device, setDevice] = useState<"desktop" | "phone">("desktop");
  const [picking, setPicking] = useState<number | null>(null);
  const [over, setOver] = useState<number | "tray" | null>(null);

  const set = (i: number, patch: Partial<BundleMoment>) => onChange(moments.map((m, k) => (k === i ? { ...m, ...patch } : m)));
  const move = (i: number, j: number) => {
    if (j < 0 || j >= moments.length || i === j) return;
    const next = [...moments];
    const [m] = next.splice(i, 1);
    next.splice(j, 0, m);
    onChange(next);
    onOpen(j);
  };
  const nameOf = (key: string) => slots.find((s) => slotKey(s) === key)?.name ?? null;
  const placed = new Set(moments.flatMap((m) => m.pieces));
  const loose = slots.filter((s) => !placed.has(slotKey(s)));

  /** A piece dropped on a moment leaves the one it came from. */
  const dropPiece = (raw: string, to: number | null) => {
    const { key, from } = JSON.parse(raw) as { key: string; from: number | null };
    if (from === to) return;
    onChange(
      moments.map((m, i) =>
        i === to
          ? { ...m, pieces: m.pieces.includes(key) ? m.pieces : [...m.pieces, key] }
          : i === from
            ? { ...m, pieces: m.pieces.filter((k) => k !== key) }
            : m,
      ),
    );
  };
  const onDropTo = (i: number | null) => (e: React.DragEvent) => {
    e.preventDefault();
    setOver(null);
    const piece = e.dataTransfer.getData(PIECE);
    if (piece) return dropPiece(piece, i);
    const from = e.dataTransfer.getData(MOMENT);
    if (from && i != null) move(Number(from), i);
  };
  const onOver = (i: number | "tray") => (e: React.DragEvent) => {
    const types = Array.from(e.dataTransfer.types);
    if (!types.includes(PIECE) && !types.includes(MOMENT)) return;
    e.preventDefault();
    if (over !== i) setOver(i);
  };

  const chip = (key: string, from: number | null) => (
    <span
      key={key}
      draggable
      onDragStart={(e) => {
        e.stopPropagation();
        e.dataTransfer.setData(PIECE, JSON.stringify({ key, from }));
        e.dataTransfer.effectAllowed = "move";
      }}
      className="inline-flex cursor-grab items-center gap-1 rounded-full border border-brand-900/8 bg-white/75 py-1 pl-2.5 pr-1.5 text-xs text-ink active:cursor-grabbing"
    >
      {nameOf(key) ?? "Removed piece"}
      {from != null ? (
        <button
          type="button"
          aria-label={`Take ${nameOf(key) ?? "this piece"} out`}
          onClick={() => set(from, { pieces: moments[from].pieces.filter((k) => k !== key) })}
          className="rounded-full p-0.5 text-ink-subtle hover:bg-brand-50/80 hover:text-ink"
        >
          <X size={11} />
        </button>
      ) : null}
    </span>
  );

  const segment = "rounded-md px-2.5 py-1 text-xs transition";
  const on = "bg-white font-medium text-ink shadow-sm";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        <div className="flex items-center gap-2 text-xs text-ink-muted">
          Height
          <span className="inline-flex rounded-lg bg-brand-900/5 p-0.5">
            {(Object.keys(HEIGHT_LABEL) as MomentsLayout["height"][]).map((h) => (
              <button key={h} type="button" aria-pressed={layout.height === h} onClick={() => onLayout({ ...layout, height: h })} className={clsx(segment, layout.height === h && on)}>
                {HEIGHT_LABEL[h]}
              </button>
            ))}
          </span>
        </div>
        {moments.length > 1 ? (
          <label className="flex items-center gap-2 text-xs text-ink-muted">
            Opens on
            <select
              value={Math.min(layout.open, moments.length - 1)}
              onChange={(e) => onLayout({ ...layout, open: Number(e.target.value) })}
              className="rounded-lg border border-brand-900/8 bg-white/75 px-2 py-1 text-xs text-ink"
            >
              {moments.map((m, i) => (
                <option key={m.id} value={i}>
                  {m.title || `Moment ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {moments.length === 0 ? (
        <p className="text-sm text-ink-muted">
          None yet. A moment is a photo that opens to show its pieces, like &ldquo;In the shower&rdquo; or &ldquo;At the
          sink&rdquo;. One on its own shows as a wide photo.
        </p>
      ) : (
        <ul className="space-y-3">
          {moments.map((m, i) => {
            const problem = momentProblem(m, slots);
            const isOpen = i === open;
            const focus = (device === "phone" ? (m.focusPhone ?? m.focus) : m.focus) ?? CENTERED;
            return (
              <li
                key={m.id}
                onDragOver={onOver(i)}
                onDragLeave={() => setOver(null)}
                onDrop={onDropTo(i)}
                className={clsx("rounded-xl border bg-white/75 p-3 transition", over === i ? "border-brand-400 ring-2 ring-brand-100" : "border-brand-900/8")}
              >
                <div className="flex items-center gap-2">
                  <span
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(MOMENT, String(i));
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    title="Drag to reorder"
                    className="cursor-grab text-ink-subtle active:cursor-grabbing"
                  >
                    <GripVertical size={15} />
                  </span>
                  <button
                    type="button"
                    onClick={() => (m.image ? onOpen(i) : setPicking(i))}
                    aria-label={m.image ? `Work on ${m.title || `moment ${i + 1}`}` : "Choose a photo"}
                    className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-brand-900/8 bg-brand-900/5 text-ink-subtle hover:border-brand-400"
                  >
                    {m.image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                    ) : (
                      <ImagePlus size={16} />
                    )}
                  </button>
                  <input
                    id={`f-moment-${i}`}
                    value={m.title}
                    onFocus={() => onOpen(i)}
                    onChange={(e) => set(i, { title: e.target.value })}
                    placeholder="In the shower"
                    aria-label="Moment title"
                    maxLength={40}
                    className="min-w-0 flex-1 rounded-lg border border-brand-900/8 bg-white/75 px-3 py-1.5 text-sm text-ink focus:border-brand-400 focus:outline-none"
                  />
                  <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, i - 1)} className="p-1 text-ink-subtle hover:text-ink disabled:opacity-30">
                    <ArrowUp size={14} />
                  </button>
                  <button type="button" aria-label="Move down" disabled={i === moments.length - 1} onClick={() => move(i, i + 1)} className="p-1 text-ink-subtle hover:text-ink disabled:opacity-30">
                    <ArrowDown size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label={`Remove ${m.title || "this moment"}`}
                    onClick={() => onChange(moments.filter((_, k) => k !== i))}
                    className="rounded p-1 text-ink-subtle hover:bg-red-50 hover:text-red-700"
                  >
                    <X size={14} />
                  </button>
                </div>

                <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                  {m.pieces.map((k) => chip(k, i))}
                  {slots.some((s) => !m.pieces.includes(slotKey(s))) ? (
                    <select
                      value=""
                      aria-label="Add a piece to this moment"
                      onChange={(e) => e.target.value && set(i, { pieces: [...m.pieces, e.target.value] })}
                      className="rounded-full border border-dashed border-brand-900/8 bg-transparent px-2 py-1 text-xs text-ink-muted"
                    >
                      <option value="">Add a piece…</option>
                      {slots
                        .filter((s) => !m.pieces.includes(slotKey(s)))
                        .map((s) => (
                          <option key={slotKey(s)} value={slotKey(s)}>
                            {s.name}
                          </option>
                        ))}
                    </select>
                  ) : null}
                </div>

                {isOpen && m.image ? (
                  <div className="mt-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex rounded-lg bg-brand-900/5 p-0.5">
                        <button type="button" aria-pressed={device === "desktop"} onClick={() => setDevice("desktop")} className={clsx(segment, "inline-flex items-center gap-1", device === "desktop" && on)}>
                          <Monitor size={12} /> Desktop
                        </button>
                        <button type="button" aria-pressed={device === "phone"} onClick={() => setDevice("phone")} className={clsx(segment, "inline-flex items-center gap-1", device === "phone" && on)}>
                          <Smartphone size={12} /> Phone
                        </button>
                      </span>
                      <span className="flex gap-3 text-xs">
                        {device === "phone" && m.focusPhone ? (
                          <button type="button" onClick={() => set(i, { focusPhone: undefined })} className="text-ink-muted underline underline-offset-2 hover:text-ink">
                            Same as desktop
                          </button>
                        ) : null}
                        <button type="button" onClick={() => setPicking(i)} className="text-ink-muted underline underline-offset-2 hover:text-ink">
                          Change photo
                        </button>
                      </span>
                    </div>
                    <div className={device === "phone" ? "mx-auto max-w-56" : undefined}>
                      <PhotoFramer
                        key={`${m.id}-${device}-${m.image}`}
                        url={m.image}
                        focus={focus}
                        aspect={panelAspect(device, layout.height, moments.length)}
                        label={m.title || "this photo"}
                        onChange={(f) => set(i, device === "phone" ? { focusPhone: f } : { focus: f })}
                        overlay={
                          <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-b from-transparent to-black/70 px-4 pb-3 pt-12 font-serif text-xl text-white">
                            {m.title || "Title"}
                          </span>
                        }
                      />
                    </div>
                  </div>
                ) : m.image ? (
                  <button type="button" onClick={() => onOpen(i)} className="mt-2 text-xs text-ink-muted underline underline-offset-2 hover:text-ink">
                    Position the photo
                  </button>
                ) : null}
                {problem ? <p className="mt-2 text-xs text-warning">{problem} It stays off the page until then.</p> : null}
              </li>
            );
          })}
        </ul>
      )}

      {moments.length && slots.length ? (
        <div
          onDragOver={onOver("tray")}
          onDragLeave={() => setOver(null)}
          onDrop={onDropTo(null)}
          className={clsx("rounded-xl border border-dashed px-3 py-2.5 transition", over === "tray" ? "border-brand-400 bg-brand-50/50" : "border-brand-900/8")}
        >
          <p className="text-xs text-ink-muted">{loose.length ? "Not in a moment. Drag one onto a moment:" : "Every piece is in a moment. Drag one here to take it out."}</p>
          {loose.length ? <div className="mt-2 flex flex-wrap gap-1.5">{loose.map((s) => chip(slotKey(s), null))}</div> : null}
        </div>
      ) : null}

      {moments.length < MAX_MOMENTS ? (
        <button
          type="button"
          onClick={() => {
            onChange([
              ...moments,
              { id: `m${Date.now().toString(36)}`, title: "", image: "", pieces: moments.length ? [] : slots.map(slotKey) },
            ]);
            onOpen(moments.length);
          }}
          className={btnLine}
        >
          <Plus size={14} /> Add a moment
        </button>
      ) : null}

      <MediaLibraryModal
        open={picking != null}
        libraryOnly
        inbox={BUNDLE_INBOX}
        onClose={() => setPicking(null)}
        onSelect={(url) => {
          // A new photo starts centered: the old framing was for the old one.
          if (picking != null && isPhotoUrl(url)) {
            set(picking, { image: url, focus: undefined, focusPhone: undefined });
            onOpen(picking);
          }
          setPicking(null);
        }}
      />
    </div>
  );
}
