"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, ImagePlus, Plus, X } from "lucide-react";
import MediaLibraryModal from "@/components/templates/MediaLibraryModal";
import { MAX_MOMENTS, isPhotoUrl, momentProblem, slotKey, type BundleMoment, type BundleSlot } from "@/lib/bundles";
import { BUNDLE_INBOX } from "./BundlePhotos";

/**
 * The moments on a bundle's page: a title, a photo and the pieces that belong
 * to it. The page shows the section once there are two.
 */
export default function BundleMoments({
  moments,
  slots,
  onChange,
}: {
  moments: BundleMoment[];
  slots: BundleSlot[];
  onChange: (moments: BundleMoment[]) => void;
}) {
  const [picking, setPicking] = useState<number | null>(null);
  const set = (i: number, patch: Partial<BundleMoment>) =>
    onChange(moments.map((m, k) => (k === i ? { ...m, ...patch } : m)));
  const move = (i: number, dir: -1 | 1) => {
    const j = i + dir;
    if (j < 0 || j >= moments.length) return;
    const next = [...moments];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const placed = new Set(moments.flatMap((m) => m.pieces));
  const missing = moments.length ? slots.filter((s) => !placed.has(slotKey(s))) : [];

  return (
    <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-ink">Moments</h2>
        <span className="text-xs text-ink-muted">Best for larger bundles. Shown once there are at least two.</span>
      </div>

      {moments.length ? (
        <ul className="space-y-3">
          {moments.map((m, i) => {
            const problem = momentProblem(m, slots);
            return (
              <li key={i} className="flex gap-4 rounded-lg border border-line p-3">
                <button
                  type="button"
                  onClick={() => setPicking(i)}
                  aria-label={`Choose the photo for ${m.title || "this moment"}`}
                  className="grid h-28 w-24 shrink-0 place-items-center overflow-hidden rounded-lg border border-line bg-surface-sunken text-ink-subtle transition hover:border-brand-400"
                >
                  {m.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={m.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                  ) : (
                    <ImagePlus size={18} />
                  )}
                </button>
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      value={m.title}
                      onChange={(e) => set(i, { title: e.target.value })}
                      placeholder="In the shower"
                      aria-label="Moment title"
                      maxLength={40}
                      className="w-full rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink focus:border-brand-400 focus:outline-none"
                    />
                    <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} className="p-1 text-ink-subtle hover:text-ink disabled:opacity-30">
                      <ArrowUp size={14} />
                    </button>
                    <button type="button" aria-label="Move down" disabled={i === moments.length - 1} onClick={() => move(i, 1)} className="p-1 text-ink-subtle hover:text-ink disabled:opacity-30">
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
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {slots.map((s) => {
                      const key = slotKey(s);
                      return (
                        <label key={key} className="flex items-center gap-1.5 text-sm text-ink">
                          <input
                            type="checkbox"
                            checked={m.pieces.includes(key)}
                            onChange={(e) =>
                              set(i, { pieces: e.target.checked ? [...m.pieces, key] : m.pieces.filter((k) => k !== key) })
                            }
                          />
                          {s.name}
                        </label>
                      );
                    })}
                  </div>
                  {problem ? <p className="text-xs text-warning">{problem} It stays off the page until then.</p> : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-ink-muted">
          None yet. A moment is a photo that opens to show its pieces, like &ldquo;In the shower&rdquo; or &ldquo;At the
          sink&rdquo;.
        </p>
      )}

      {missing.length ? (
        <p className="text-xs text-ink-muted">In no moment yet: {missing.map((s) => s.name).join(", ")}.</p>
      ) : null}

      {moments.length < MAX_MOMENTS ? (
        <button
          type="button"
          onClick={() => onChange([...moments, { title: "", image: "", pieces: [] }])}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-medium text-ink transition hover:bg-surface-sunken"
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
          if (picking != null && isPhotoUrl(url)) set(picking, { image: url });
          setPicking(null);
        }}
      />
    </section>
  );
}
