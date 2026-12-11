"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Sparkles, X } from "lucide-react";
import { registerUploadPrompt, type PhotoAnswers, type ShareScope, type UploadAsk } from "@/lib/images/uploadPrompt";
import { lastImageListing, listImages } from "./api";
import type { LibraryFolder } from "./types";

const fieldClass =
  "w-full rounded-xl border border-gray-300 bg-white px-3.5 py-2.5 text-[15px] text-gray-900 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-200";
const labelClass = "mb-1.5 block text-sm font-medium text-gray-700";

/** "IMG_spring-hero_banner.jpg" → "IMG spring hero banner": a starting name the person can fix. */
function nameFrom(file: string): string {
  const words = file
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "";
}

type Open = { ask: UploadAsk; done: (answers: PhotoAnswers[] | null) => void };

/**
 * The photo details prompt, mounted once in the app shell. Every upload opens
 * it (lib/images/uploadPrompt.ts) before anything is sent: one photo at a
 * time, with Back and Next when several were chosen. The folder and "who can
 * use it" picked for one photo carry to the ones not yet looked at.
 */
export default function UploadDetailsHost() {
  const [open, setOpen] = useState<Open | null>(null);
  const [answers, setAnswers] = useState<PhotoAnswers[]>([]);
  const [seen, setSeen] = useState<boolean[]>([]);
  const [at, setAt] = useState(0);
  const [folders, setFolders] = useState<LibraryFolder[]>(() => lastImageListing()?.folders ?? []);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(
    () =>
      registerUploadPrompt(
        (ask) =>
          new Promise((done) => {
            // Product photos already go to reps unless switched off; library images start with the team only.
            const share: ShareScope = ask.folder === null ? "third_party" : "internal";
            setAnswers(ask.files.map((f) => ({ title: nameFrom(f.name), altText: "", description: "", shareScope: share, folder: ask.folder })));
            setSeen(ask.files.map((_, i) => i === 0));
            setAt(0);
            setOpen({ ask, done });
            // The folder list is the library's own; fetch it if this tab hasn't opened the library yet.
            if (ask.folder !== null && !lastImageListing()) {
              listImages()
                .then((l) => setFolders(l.folders))
                .catch(() => undefined);
            } else if (lastImageListing()) setFolders(lastImageListing()!.folders);
          }),
      ),
    [],
  );

  const previews = useMemo(() => (open ? open.ask.files.map((f) => URL.createObjectURL(f.blob)) : []), [open]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  /** Library folders a photo can be filed into, with their full path as the label. */
  const folderOptions = useMemo(() => {
    const nameOf = new Map(folders.map((f) => [f.id, f.name]));
    const label = (id: string) =>
      id
        .split("/")
        .map((_, i, segs) => nameOf.get(segs.slice(0, i + 1).join("/")) ?? segs[i])
        .join(" › ");
    const list = folders
      .filter((f) => !f.readOnly && !f.id.startsWith("~") && f.id !== "root")
      .map((f) => ({ id: f.id, label: label(f.id), inbox: f.kind === "inbox" }))
      .sort((a, z) => Number(z.inbox) - Number(a.inbox) || a.label.localeCompare(z.label));
    const start = open?.ask.folder;
    return start && !list.some((f) => f.id === start) ? [{ id: start, label: label(start), inbox: false }, ...list] : list;
  }, [folders, open]);

  const close = (result: PhotoAnswers[] | null) => {
    open?.done(result);
    setOpen(null);
  };

  useEffect(() => {
    if (!open) return;
    nameRef.current?.focus();
    nameRef.current?.select();
  }, [open, at]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      open.done(null);
      setOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;
  const { ask } = open;
  const total = ask.files.length;
  const a = answers[at];
  const last = at === total - 1;

  const set = (patch: Partial<PhotoAnswers>) =>
    setAnswers((prev) =>
      prev.map((x, i) => {
        if (i === at) return { ...x, ...patch };
        // Folder and sharing carry forward to photos not yet looked at.
        if (i > at && !seen[i]) return { ...x, ...("folder" in patch ? { folder: patch.folder! } : {}), ...("shareScope" in patch ? { shareScope: patch.shareScope! } : {}) };
        return x;
      }),
    );

  const go = (to: number) => {
    setSeen((prev) => prev.map((s, i) => s || i === to));
    setAt(to);
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-gray-900/60 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Photo details">
      <form
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
        onSubmit={(e) => {
          e.preventDefault();
          if (last) close(answers);
          else go(at + 1);
        }}
      >
        <div className="flex flex-shrink-0 items-center justify-between gap-4 px-6 pb-2 pt-5">
          <h2 className="text-xl font-semibold text-gray-900">
            Photo details
            {total > 1 ? <span className="ml-2 text-base font-normal text-gray-500">Photo {at + 1} of {total}</span> : null}
          </h2>
          <button type="button" onClick={() => close(null)} className="shrink-0 rounded-full p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900" aria-label="Cancel upload">
            <X size={22} />
          </button>
        </div>

        <div className="grid flex-1 gap-6 overflow-y-auto px-6 pb-5 pt-3 md:grid-cols-[2fr_3fr]">
          <div className="space-y-2">
            <div className="flex aspect-square items-center justify-center overflow-hidden rounded-2xl bg-gray-100">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={previews[at]} alt="" className="max-h-full max-w-full object-contain" />
            </div>
            <div className="truncate text-sm text-gray-500" title={ask.files[at].name}>
              {ask.files[at].name}
            </div>
          </div>

          <div className="space-y-4">
            <div>
              <label className={labelClass} htmlFor="upload-name">
                Name
              </label>
              <input id="upload-name" ref={nameRef} type="text" value={a.title} onChange={(e) => set({ title: e.target.value })} maxLength={200} className={fieldClass} />
            </div>

            <div>
              <label className={labelClass} htmlFor="upload-folder">
                Folder
              </label>
              {ask.folder === null ? (
                <div className="text-[15px] text-gray-900">{ask.place}</div>
              ) : (
                <select id="upload-folder" value={a.folder ?? ""} onChange={(e) => set({ folder: e.target.value })} className={fieldClass}>
                  {folderOptions.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <div className={labelClass}>Who can use it</div>
              <div className="inline-flex w-full rounded-xl bg-gray-100 p-1">
                {(
                  [
                    { key: "internal", label: "Our team" },
                    { key: "third_party", label: "Our team + reps" },
                  ] as { key: ShareScope; label: string }[]
                ).map((o) => (
                  <button
                    key={o.key}
                    type="button"
                    onClick={() => set({ shareScope: o.key })}
                    className={`flex-1 rounded-lg px-3 py-2 text-[15px] font-medium transition ${a.shareScope === o.key ? "bg-white text-gray-900 shadow-sm" : "text-gray-500 hover:text-gray-800"}`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className={labelClass}>Where it&apos;s used</div>
              <div className="text-[15px] text-gray-700">{ask.usedIn}</div>
            </div>

            <div>
              <label className={labelClass} htmlFor="upload-description">
                Description
              </label>
              <textarea
                id="upload-description"
                value={a.description}
                onChange={(e) => set({ description: e.target.value })}
                rows={2}
                maxLength={2000}
                placeholder="Notes, usage guidance, photographer…"
                className={`${fieldClass} resize-none`}
              />
            </div>

            <div>
              <label className={labelClass} htmlFor="upload-alt">
                Alt text
              </label>
              <input id="upload-alt" type="text" value={a.altText} onChange={(e) => set({ altText: e.target.value })} maxLength={500} placeholder="Describe the image for screen readers" className={fieldClass} />
            </div>

            <p className="flex items-start gap-1.5 text-sm text-gray-500">
              <Sparkles size={15} className="mt-0.5 shrink-0 text-violet-500" />
              Leave the description or alt text empty and Sage writes it after the upload. You can change it later.
            </p>
          </div>
        </div>

        <div className="flex flex-shrink-0 items-center justify-between gap-3 border-t border-gray-100 px-6 py-4">
          <button type="button" onClick={() => close(null)} className="rounded-full px-4 py-2.5 text-[15px] font-medium text-gray-600 hover:bg-gray-100">
            Cancel upload
          </button>
          <div className="flex items-center gap-2">
            {total > 1 ? (
              <button type="button" disabled={at === 0} onClick={() => go(at - 1)} className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-4 py-2.5 text-[15px] font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40">
                <ChevronLeft size={16} /> Back
              </button>
            ) : null}
            {total > 1 && !last ? (
              <button type="button" onClick={() => close(answers)} className="rounded-full px-4 py-2.5 text-[15px] font-medium text-gray-600 hover:bg-gray-100" title="Upload every photo now with the details as they stand">
                Upload all {total} now
              </button>
            ) : null}
            <button type="submit" className="inline-flex items-center gap-1 rounded-full bg-gray-900 px-5 py-2.5 text-[15px] font-medium text-white hover:bg-gray-700">
              {last ? (total > 1 ? `Upload ${total} photos` : "Upload photo") : "Next photo"}
              {last ? null : <ChevronRight size={16} />}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
