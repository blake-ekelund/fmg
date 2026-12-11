"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check, ImagePlus, Images, Loader2, Upload, X } from "lucide-react";
import clsx from "clsx";
import MediaLibraryModal from "@/components/templates/MediaLibraryModal";
import { askForUploadBatch, endUploadBatch, uploadToFolder } from "@/lib/images/client";
import {
  MAX_PHOTOS,
  MAX_PHOTOS_SHOWN,
  PHOTO_WHEN_LABEL,
  easternToday,
  isPhotoUrl,
  photoProblem,
  photoShows,
  type BundlePhoto,
  type BundleStatus,
  type PhotoWhen,
} from "@/lib/bundles";

/** Image Library folder bundle uploads land in. */
export const BUNDLE_INBOX = "bundle-uploads";

/** dataTransfer type for a photo being dragged to a new position. */
const DRAG_TYPE = "application/x-fmg-bundle-photo";

const btn =
  "inline-flex items-center gap-1.5 rounded-lg border border-brand-900/8 px-3 py-1.5 text-sm font-medium text-ink transition hover:bg-brand-50/80 disabled:opacity-50";
const overlay = "rounded-full bg-white/95 p-1.5 text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40";

/**
 * A bundle's photos, worked like a product's: one grid, drag to reorder (the
 * first leads the page), upload or pick from the Image Library, and say when
 * each one shows. Changes are part of the bundle's draft: they reach the
 * storefront when the bundle is saved.
 */
export default function BundlePhotos({
  photos,
  status,
  pieces,
  onChange,
  onBusy,
}: {
  photos: BundlePhoto[];
  status: BundleStatus;
  /** The pieces' own photos, offered one click away. */
  pieces: { key: string; name: string; images: string[] }[];
  /** An updater, so a slow upload can't undo edits made meanwhile. */
  onChange: (update: (photos: BundlePhoto[]) => BundlePhoto[]) => void;
  onBusy: (busy: boolean) => void;
}) {
  // Open to begin with on a bundle with no photos; adding one mustn't close it.
  const [startOpen] = useState(photos.length === 0);
  const [picking, setPicking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<{ url: string; after: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  // Another bundle opened mid-upload: the photo isn't for that one.
  const here = useRef(true);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
    };
  }, []);

  const full = photos.length >= MAX_PHOTOS;
  const today = easternToday();
  // A draft has no page yet, so nothing is "not showing" on it.
  const showing = photos.filter((p) => status === "draft" || photoShows(p, status, today));
  const has = (url: string) => photos.some((p) => p.url === url);

  const add = (url: string) =>
    onChange((all) => (all.some((p) => p.url === url) || all.length >= MAX_PHOTOS ? all : [...all, { url, when: "always" }]));
  const remove = (url: string) => onChange((all) => all.filter((p) => p.url !== url));
  const patch = (url: string, next: Partial<BundlePhoto>) =>
    onChange((all) => all.map((p) => (p.url === url ? { ...p, ...next } : p)));
  const setWhen = (p: BundlePhoto, when: PhotoWhen) =>
    onChange((all) => all.map((x) => (x.url === p.url ? (when === "dates" ? { ...x, when } : { url: x.url, when }) : x)));
  const move = (url: string, to: number) =>
    onChange((all) => {
      const i = all.findIndex((p) => p.url === url);
      if (i < 0) return all;
      const next = all.filter((p) => p.url !== url);
      next.splice(Math.max(0, Math.min(next.length, to)), 0, all[i]);
      return next;
    });

  function drop(target: string, after: boolean) {
    const url = dragging;
    setDragging(null);
    setDropAt(null);
    if (!url || url === target) return;
    onChange((all) => {
      const moving = all.find((p) => p.url === url);
      if (!moving) return all;
      const next = all.filter((p) => p.url !== url);
      next.splice(next.findIndex((p) => p.url === target) + (after ? 1 : 0), 0, moving);
      return next;
    });
  }

  async function upload(files: FileList | File[] | null) {
    const images = Array.from(files ?? []).filter((f) => f.type.startsWith("image/"));
    if (!images.length) {
      if (files?.length) setError("Those files aren't images.");
      return;
    }
    const list = images.slice(0, Math.max(0, MAX_PHOTOS - photos.length));
    setNotice(null);
    setError(list.length < images.length ? `A bundle holds up to ${MAX_PHOTOS} photos, so ${images.length - list.length} didn't fit.` : null);
    if (!list.length) return;
    if (!(await askForUploadBatch(list, { kind: "folder", folder: BUNDLE_INBOX }))) return;
    setUploading(true);
    onBusy(true);
    let repeats = 0;
    for (const file of list) {
      const res = await uploadToFolder(file, BUNDLE_INBOX);
      if (!here.current) break;
      if ("error" in res) {
        setError(`${file.name}: ${res.error}`);
        continue;
      }
      if (res.deduped) repeats += 1;
      add(res.url);
    }
    endUploadBatch();
    onBusy(false);
    if (!here.current) return;
    setUploading(false);
    if (repeats) setNotice(`${repeats === 1 ? "One photo was" : `${repeats} photos were`} already in the Image Library, so no copy was made.`);
  }

  return (
    <section className="space-y-4 rounded-[1.375rem] border border-white/95 bg-white/80 p-5 shadow-[inset_0_1px_0_#fff,0_0_0_1px_rgb(16_41_58/0.035),0_22px_48px_-24px_rgb(16_41_58/0.3)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-ink">
            Photos <span className="font-normal text-ink-muted">{photos.length ? `${photos.length} of ${MAX_PHOTOS}` : ""}</span>
          </h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Drag to reorder. The first one showing leads the page, which holds up to {MAX_PHOTOS_SHOWN} at a time.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={btn} disabled={full || uploading} onClick={() => setPicking(true)}>
            <Images size={14} /> Image Library
          </button>
          <button type="button" className={btn} disabled={full || uploading} onClick={() => fileRef.current?.click()}>
            {uploading ? <Loader2 size={14} className="animate-spin" /> : <Upload size={14} />} Upload photos
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              // Copied first: clearing the input empties its FileList.
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              void upload(files);
            }}
          />
        </div>
      </div>

      {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {notice ? <p className="rounded-lg bg-brand-900/5 px-3 py-2 text-sm text-ink-secondary">{notice}</p> : null}

      <div
        onDragOver={(e) => {
          if (!Array.from(e.dataTransfer.types).includes("Files")) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return;
          e.preventDefault();
          setDragOver(false);
          if (!uploading) void upload(Array.from(e.dataTransfer.files));
        }}
        className={clsx("rounded-lg", dragOver && "ring-4 ring-brand-100")}
      >
        {photos.length ? (
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
            {photos.map((p, i) => {
              const at = showing.indexOf(p);
              const problem = photoProblem(p);
              const off = at < 0;
              return (
                <li
                  key={p.url}
                  className={clsx("group relative", dragging === p.url && "opacity-40")}
                  onDragOver={(e) => {
                    if (!dragging) return;
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    const after = e.clientX > r.left + r.width / 2;
                    if (dropAt?.url !== p.url || dropAt.after !== after) setDropAt({ url: p.url, after });
                  }}
                  onDrop={(e) => {
                    if (!dragging) return;
                    e.preventDefault();
                    e.stopPropagation();
                    drop(p.url, dropAt?.url === p.url ? dropAt.after : false);
                  }}
                >
                  {dropAt?.url === p.url && dragging !== p.url ? (
                    <span
                      className={clsx(
                        "pointer-events-none absolute -top-1 bottom-0 z-10 w-1 rounded-full bg-brand-500",
                        dropAt.after ? "-right-2.5" : "-left-2.5",
                      )}
                    />
                  ) : null}
                  <div
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(DRAG_TYPE, p.url);
                      e.dataTransfer.effectAllowed = "move";
                      setDragging(p.url);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setDropAt(null);
                    }}
                    className="relative aspect-square cursor-grab overflow-hidden rounded-xl border border-brand-900/8 bg-brand-900/5 active:cursor-grabbing"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.url}
                      alt={`Photo ${i + 1}`}
                      draggable={false}
                      className={clsx("h-full w-full object-cover", off && "opacity-40")}
                    />
                    <span
                      className={clsx(
                        "pointer-events-none absolute left-2 top-2 rounded-full px-2 py-0.5 text-[11px] font-semibold empty:hidden",
                        at === 0 ? "bg-gray-900/85 text-white" : "bg-white/95 text-ink-secondary shadow-sm",
                      )}
                    >
                      {off ? "Not showing now" : at === 0 ? "First" : at >= MAX_PHOTOS_SHOWN ? `Past the first ${MAX_PHOTOS_SHOWN}` : ""}
                    </span>
                    <div className="absolute right-2 top-2">
                      <button type="button" className={overlay} onClick={() => remove(p.url)} aria-label={`Remove photo ${i + 1}`} title="Remove from this bundle (it stays in the Image Library)">
                        <X size={13} />
                      </button>
                    </div>
                    <div className="absolute inset-x-2 bottom-2 flex justify-between opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
                      <button type="button" className={overlay} disabled={i === 0} onClick={() => move(p.url, i - 1)} aria-label={`Move photo ${i + 1} earlier`}>
                        <ArrowLeft size={13} />
                      </button>
                      <button type="button" className={overlay} disabled={i === photos.length - 1} onClick={() => move(p.url, i + 1)} aria-label={`Move photo ${i + 1} later`}>
                        <ArrowRight size={13} />
                      </button>
                    </div>
                  </div>
                  <select
                    value={p.when}
                    onChange={(e) => setWhen(p, e.target.value as PhotoWhen)}
                    aria-label={`When photo ${i + 1} shows`}
                    className="mt-2 w-full rounded-lg border border-brand-900/8 bg-white/75 px-2.5 py-1.5 text-sm text-ink focus:border-brand-400 focus:outline-none"
                  >
                    {(Object.keys(PHOTO_WHEN_LABEL) as PhotoWhen[]).map((w) => (
                      <option key={w} value={w}>
                        {w === "always" ? "Always shows" : PHOTO_WHEN_LABEL[w]}
                      </option>
                    ))}
                  </select>
                  {p.when === "dates" ? (
                    <div className="mt-1.5 space-y-1.5">
                      {(["from", "until"] as const).map((k) => (
                        <label key={k} className="flex items-center gap-2 text-xs text-ink-muted">
                          <span className="w-8 shrink-0">{k === "from" ? "From" : "Until"}</span>
                          <input
                            type="date"
                            value={p[k] ?? ""}
                            onChange={(e) => patch(p.url, { [k]: e.target.value || undefined })}
                            className="min-w-0 flex-1 rounded-lg border border-brand-900/8 bg-white/75 px-2 py-1 text-xs text-ink focus:border-brand-400 focus:outline-none"
                          />
                        </label>
                      ))}
                      {problem ? <p className="text-xs text-red-700">{problem}</p> : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-brand-900/8 px-4 py-8 text-center">
            <ImagePlus size={22} className="text-ink-subtle" />
            <p className="text-sm text-ink">No photos chosen</p>
            <p className="text-xs text-ink-muted">
              Drop photos here, upload, or choose from the Image Library. Until then the page shows its pieces&apos; own product photos.
            </p>
          </div>
        )}
      </div>

      {photos.length > 0 && showing.length === 0 ? (
        <p className="text-sm text-warning">None of these shows right now, so the page shows its pieces&apos; own product photos.</p>
      ) : null}

      {pieces.some((x) => x.images.length) ? (
        <details open={startOpen}>
          <summary className="cursor-pointer text-sm font-medium text-ink">Add from the products in this bundle</summary>
          <div className="mt-3 space-y-3">
            {pieces
              .filter((x) => x.images.length)
              .map((x) => (
                <div key={x.key}>
                  <p className="mb-1 text-xs text-ink-muted">{x.name}</p>
                  <ul className="flex flex-wrap gap-2">
                    {x.images.map((url) => {
                      const on = has(url);
                      return (
                        <li key={url}>
                          <button
                            type="button"
                            aria-pressed={on}
                            aria-label={on ? "Remove this photo" : "Add this photo"}
                            disabled={!on && full}
                            onClick={() => (on ? remove(url) : add(url))}
                            className={clsx(
                              "relative block overflow-hidden rounded-lg border transition disabled:opacity-40",
                              on ? "border-brand-500 ring-2 ring-brand-200" : "border-brand-900/8 hover:border-brand-400",
                            )}
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={url} alt="" loading="lazy" className="h-16 w-16 object-cover" />
                            {on ? (
                              <span className="absolute right-1 top-1 rounded-full bg-brand-700 p-0.5 text-white">
                                <Check size={10} />
                              </span>
                            ) : null}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
          </div>
        </details>
      ) : null}

      <MediaLibraryModal
        open={picking}
        libraryOnly
        inbox={BUNDLE_INBOX}
        onClose={() => setPicking(false)}
        onSelect={(url) => {
          setPicking(false);
          setNotice(null);
          if (!isPhotoUrl(url)) setError("That photo can't be used here. Upload it instead.");
          else if (has(url)) setNotice("That photo is already in this bundle.");
          else {
            setError(null);
            add(url);
          }
        }}
      />
    </section>
  );
}
