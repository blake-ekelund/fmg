"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronLeft, ChevronRight, ImageIcon, Loader2, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { useUser } from "@/components/UserContext";
import PageMeta from "@/components/PageMeta";
import { AI_PAGE_SIZE, canGenerate, type AIGallery, type AIPhoto } from "@/lib/images/higgsfield";
import { supabase } from "@/lib/supabaseClient";
import { listImages } from "./api";
import type { LibraryImage } from "./types";
import HiggsfieldStudio from "./HiggsfieldStudio";

const button = "glass-btn disabled:opacity-50";
const primary = button + " glass-btn-primary";
const when = (p: AIPhoto) => new Date(p.savedAt).toLocaleString("en-US", {
  month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
});
const scope = (photo: AIPhoto) => photo.scope === "team" ? "FMG shared" : "Personal";

async function call(query: string, body?: object) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Sign in again to open AI Images.");
  const res = await fetch("/api/images/ai-library" + query, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json" },
    cache: "no-store",
    body: body && JSON.stringify(body),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || "Could not load AI Images.");
  return result;
}

function Review({ image, close, moved }: { image: AIPhoto; close: () => void; moved: (message: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [confirm, setConfirm] = useState(false);
  const [moving, setMoving] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function move() {
    if (moving) return;
    setMoving(true);
    setError("");
    try {
      const result = await call("", { action: "move", confirmed: true, id: image.id });
      moved(result.deduped ? "An identical image already exists in the Image Library. No duplicate was added."
        : "Moved to the Higgsfield folder in the Image Library.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not move this image.");
      setMoving(false);
    }
  }
  return (
    <dialog ref={dialog} aria-labelledby="ai-review-title" onCancel={e => { e.preventDefault(); if (!moving) close(); }}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[94vw] max-w-3xl overflow-y-auto rounded-3xl border-0 bg-white p-0 text-sm shadow-2xl backdrop:bg-slate-950/50">
      <div className="flex items-center gap-3 px-5 py-4">
        <div className="min-w-0 flex-1">
          <h2 id="ai-review-title" className="break-words text-lg font-semibold text-ink">{image.title}</h2>
          <span className="text-xs text-ink-muted">{scope(image)} · {when(image)}</span>
        </div>
        <button className={button} disabled={moving} aria-label="Close preview" onClick={close}><X size={16} /></button>
      </div>
      {image.preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="max-h-[52dvh] w-full bg-gray-50 object-contain" src={image.preview} alt={image.title}
          onError={() => setError("Preview unavailable. Close this window and refresh AI Images.")} />
      )}
      <div className="space-y-3 p-5 text-ink-secondary">
        {error && <p role="alert" className="text-red-800">{error}</p>}
        {confirm ? <>
          <p className="font-semibold text-ink">Move this photo to the Image Library?</p>
          <p>It will leave AI Images and become available in FMG’s image pickers. Anyone with the file link can view it.
            New files have rep sharing off. Existing copies keep their settings. Nothing gets published to a store.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button disabled={moving} className={button} onClick={() => setConfirm(false)}>Cancel</button>
            <button disabled={moving || !!error} className={primary} onClick={() => void move()}>
              {moving && <Loader2 size={15} className="animate-spin" />} {moving ? "Moving…" : "Confirm move"}
            </button>
          </div>
        </> : <>
          <p>Check the packaging, labels and colors before moving this photo.</p>
          <div className="flex flex-wrap justify-end gap-2">
            <button className={button} onClick={close}>Keep in AI Images</button>
            <button disabled={!image.preview || !!error} className={primary} onClick={() => setConfirm(true)}>
              Move to Image Library <ArrowRight size={15} />
            </button>
          </div>
        </>}
      </div>
    </dialog>
  );
}

export default function AIImageLibrary() {
  const { profile, loading } = useUser();
  const allowed = !loading && canGenerate(profile?.access);
  const [gallery, setGallery] = useState<AIGallery>();
  const [page, setPage] = useState(0);
  const [needle, setNeedle] = useState("");
  const [query, setQuery] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [review, setReview] = useState<AIPhoto>();
  const [references, setReferences] = useState<LibraryImage[]>();
  const [opening, setOpening] = useState(false);
  const [studioError, setStudioError] = useState("");
  const reload = useCallback(() => setRefresh(r => r + 1), []);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query !== needle.trim()) { setQuery(needle.trim()); setPage(0); }
    }, 250);
    return () => clearTimeout(timer);
  }, [needle, query]);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    setBusy(true);
    setError("");
    call("?" + new URLSearchParams({ page: String(page), q: query })).then((result: AIGallery) => {
      if (!live) return;
      if (page && !result.images.length) { setPage(0); return; }
      setGallery(result);
    }).catch(e => { if (live) { setGallery(undefined); setError(e.message); } })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [allowed, page, query, refresh, profile?.id]);

  useEffect(() => {
    if (!allowed || references || review) return;
    const update = () => { if (!document.hidden) reload(); };
    const timer = setInterval(update, 90000);
    document.addEventListener("visibilitychange", update);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", update); };
  }, [allowed, references, review, reload]);

  async function openStudio() {
    setStudioError(""); setNotice(""); setOpening(true);
    try { setReferences((await listImages()).images); }
    catch (e) { setStudioError(e instanceof Error ? e.message : "Could not load the reference photos."); }
    finally { setOpening(false); }
  }

  if (!allowed) return <p className="p-6 text-sm text-ink-muted">{loading ? "Loading…" : "AI Images is available to owners, admins and marketing staff."}</p>;
  const create = <button className={primary} disabled={opening} onClick={() => void openStudio()}>
    {opening ? <Loader2 className="animate-spin" size={16} /> : <Sparkles size={16} />} Open Higgsfield
  </button>;
  const pages = Math.ceil((gallery?.count ?? 0) / AI_PAGE_SIZE);
  return (
    <main className="mx-auto w-full max-w-[1560px] space-y-5 p-5 md:p-8">
      <PageMeta title="AI Images" description="Higgsfield product photography for review." />
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="max-w-2xl">
          <h1 className="font-display text-2xl font-semibold text-ink">AI Images</h1>
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">Higgsfield saves new images here automatically. Only photos you move to the Image Library appear in FMG’s image pickers.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className={button} href="/marketing/assets"><ImageIcon size={16} /> Image Library</Link>
          {create}
        </div>
      </header>
      {notice && <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><Check size={16} />{notice}</p>}
      {studioError && <p role="alert" className="text-sm text-red-800">{studioError}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-white/80 px-3 py-2.5 sm:max-w-sm">
          <Search size={16} className="shrink-0 text-ink-muted" />
          <input type="search" aria-label="Search AI images" placeholder="Search by title or SKU" value={needle}
            maxLength={130} onChange={e => setNeedle(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
        {gallery && <span className="text-sm text-ink-muted">{gallery.count} {gallery.count === 1 ? "image" : "images"}</span>}
        <button className={button + " ml-auto"} disabled={busy} onClick={reload} aria-label="Refresh AI images">
          <RefreshCw size={15} className={busy ? "animate-spin" : ""} /><span className="hidden sm:inline">Refresh</span>
        </button>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!gallery && busy && <p role="status" className="py-12 text-center text-ink-muted">Loading AI images…</p>}
      {gallery && !gallery.images.length && <section className="glass-card flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="rounded-2xl bg-violet-100 p-4 text-violet-700"><Sparkles size={26} /></span>
        <h2 className="text-lg font-semibold text-ink">{query ? "No matching images" : "No AI images yet"}</h2>
        <p className="max-w-md text-sm leading-relaxed text-ink-secondary">{query ? "Try a different title or SKU." :
          "Open Higgsfield, select one or two reference photos and describe the scene. You can close the window after submission and come back here to review the result."}</p>
        {query && <button className={button} onClick={() => setNeedle("")}>Clear search</button>}
      </section>}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {gallery?.images.map(photo => (
          <button key={photo.id} onClick={() => setReview(photo)} className="glass-card group min-w-0 overflow-hidden text-left transition hover:shadow-lg focus-visible:ring-2 focus-visible:ring-brand-500">
            {photo.preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img loading="lazy" src={photo.preview} alt="" className="aspect-square w-full bg-white object-contain" />
            ) : <span className="flex aspect-square items-center justify-center bg-gray-50 text-sm">Refresh preview</span>}
            <span className="block p-3">
              <span className="line-clamp-2 break-words text-sm font-semibold text-ink">{photo.title}</span>
              <span className="mt-1 block text-xs text-ink-muted">{when(photo)}</span>
              <span className="mt-2 flex flex-wrap justify-between gap-1 text-xs">
                <span className="text-ink-muted">{scope(photo)}</span>
                <span className="font-medium text-brand-700 group-hover:underline">Review →</span>
              </span>
            </span>
          </button>
        ))}
      </div>
      {gallery && pages > 1 && <footer className="flex items-center justify-center gap-3 text-sm text-ink-secondary">
        <button className={button} disabled={!page || busy} aria-label="Previous page" onClick={() => setPage(p => p - 1)}><ChevronLeft size={16} /></button>
        Page {page + 1} of {pages}
        <button className={button} disabled={!gallery.hasMore || busy} aria-label="Next page" onClick={() => setPage(p => p + 1)}><ChevronRight size={16} /></button>
      </footer>}
      {review && <Review image={review} close={() => setReview(undefined)} moved={message => {
        setGallery(g => g && { ...g, images: g.images.filter(i => i.id !== review.id), count: g.count - 1 });
        setNotice(message); setReview(undefined); reload();
      }} />}
      {references && <HiggsfieldStudio images={references} picked={new Set<string>()}
        close={() => { setReferences(undefined); reload(); }}
        onArchived={() => { setPage(0); setNeedle(""); setQuery(""); reload(); }} />}
    </main>
  );
}
