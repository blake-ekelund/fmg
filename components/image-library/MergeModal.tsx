"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { displayName } from "./format";
import type { LibraryImage } from "./types";

/**
 * "Merge duplicates": the picked photos side by side, one marked as the photo
 * to keep (the largest file to start with, as the likeliest original).
 * Everything that shows one of the others shows the kept photo afterwards.
 */
export default function MergeModal({
  images,
  busy,
  error,
  onClose,
  onMerge,
}: {
  images: LibraryImage[];
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onMerge: (keep: string) => void;
}) {
  // A product can only hold a product photo, so with one in the mix the photo to keep must be one too.
  const hasProduct = images.some((i) => i.source === "product");
  const canKeep = (i: LibraryImage) => !hasProduct || i.source === "product";
  const [keep, setKeep] = useState(() => {
    const ok = images.filter((i) => !images.some((x) => x.source === "product") || i.source === "product");
    return ok.reduce((a, b) => (b.size > a.size ? b : a), ok[0]).path;
  });
  const others = images.length - 1;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-900/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Merge duplicates">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex flex-shrink-0 items-start justify-between gap-4 px-6 pb-2 pt-5">
          <div>
            <h2 className="text-xl font-semibold text-gray-900">Merge duplicates</h2>
            <p className="mt-1 text-[15px] text-gray-600">Click the photo to keep. Only merge photos that are the same picture.</p>
          </div>
          <button type="button" onClick={onClose} disabled={busy} className="shrink-0 rounded-full p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900" aria-label="Close">
            <X size={22} />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-2 gap-3 overflow-y-auto px-6 py-4 sm:grid-cols-3 md:grid-cols-4">
          {images.map((img) => {
            const on = img.path === keep;
            return (
              <button
                key={img.path}
                type="button"
                onClick={() => setKeep(img.path)}
                disabled={busy || !canKeep(img)}
                title={canKeep(img) ? undefined : "Can't be the one to keep: products can only hold a product photo"}
                aria-pressed={on}
                className={`relative overflow-hidden rounded-2xl border-2 text-left transition ${on ? "border-emerald-500 ring-2 ring-emerald-200" : "border-gray-200 hover:border-gray-400"}`}
              >
                <div className="flex aspect-square items-center justify-center bg-gray-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={img.thumb ?? img.url} alt="" loading="lazy" className={`max-h-full max-w-full object-contain ${on ? "" : "opacity-60"}`} />
                </div>
                <div className="px-2.5 py-2">
                  <div className="truncate text-sm font-medium text-gray-900">{displayName(img)}</div>
                  <div className="text-xs text-gray-500">
                    {img.source === "product" ? "Product photo" : img.size ? `${Math.max(1, Math.round(img.size / 1024)).toLocaleString()} KB` : " "}
                  </div>
                </div>
                {on ? (
                  <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white">
                    <Check size={13} /> Keep
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="flex-shrink-0 space-y-3 border-t border-gray-100 px-6 py-4">
          <p className="text-sm text-gray-600">
            Every product, page, blog post, email and bundle that uses the other {others === 1 ? "photo" : `${others} photos`} will show the kept photo instead. The other{" "}
            {others === 1 ? "photo leaves" : "photos leave"} the library now and {others === 1 ? "is" : "are"} deleted after 30 days, so emails already sent keep their picture until then. This can&apos;t be undone
            from here.
            {hasProduct ? " Product photos are in the mix, so the one to keep must be a product photo." : ""}
          </p>
          {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} disabled={busy} className="rounded-full px-4 py-2.5 text-[15px] font-medium text-gray-600 hover:bg-gray-100">
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onMerge(keep)}
              disabled={busy}
              className="inline-flex items-center gap-2 rounded-full bg-gray-900 px-5 py-2.5 text-[15px] font-medium text-white hover:bg-gray-700 disabled:opacity-50"
            >
              {busy ? <Loader2 size={16} className="animate-spin" /> : null}
              Merge {images.length} into 1
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
