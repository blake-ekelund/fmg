"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Package, RotateCcw, Trash2, ChevronLeft, ChevronRight, ImageIcon, Loader2, RefreshCw, Search, Sparkles, X } from "lucide-react";
import { useUser } from "@/components/UserContext";
import PageMeta from "@/components/PageMeta";
import { AI_PAGE_SIZE, canGenerate, type AIGallery, type AIPhoto, type AIAction, type AIProduct } from "@/lib/images/higgsfield";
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

type ReviewState = { photos: AIPhoto[]; action?: AIAction };
const labels = {
  move: "Move to Image Library", product: "Move to product", trash: "Delete", restore: "Restore", purge: "Delete forever",
};
const counts = (n: number) => n + (n === 1 ? " image" : " images");

function Actions({ trash, choose }: { trash: boolean; choose: (action: AIAction) => void }) {
  return <>
    {trash ? <button className={button} onClick={() => choose("restore")}><RotateCcw size={15} /> Restore</button> : <>
      <button className={button} onClick={() => choose("move")}><ImageIcon size={15} /> Move to Image Library</button>
      <button className={button} onClick={() => choose("product")}><Package size={15} /> Move to product</button>
    </>}
    <button className={button + " text-red-700"} onClick={() => choose(trash ? "purge" : "trash")}>
      <Trash2 size={15} /> {trash ? "Delete forever" : "Delete"}
    </button>
  </>;
}

function ProductPicker({ choose }: { choose: (p: AIProduct) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<AIProduct[]>([]);
  const [info, setInfo] = useState("Type at least two characters.");
  useEffect(() => {
    let live = true;
    const text = query.trim();
    if (text.length < 2) return;
    const timer = setTimeout(() => {
      call("?products=" + encodeURIComponent(text)).then(({ products }) => {
        if (live) { setResults(products); setInfo(products.length ? "" : "No matching products."); }
      }).catch(() => { if (live) setInfo("Search failed. Try again."); });
    }, 300);
    return () => { clearTimeout(timer); live = false; };
  }, [query]);
  return <div className="space-y-2">
    <label className="block font-medium text-ink">Choose the product library
      <input type="search" className="mt-1 block w-full rounded-xl border border-line p-3 font-normal" value={query}
        onChange={e => {
          setResults([]); setQuery(e.target.value);
          setInfo(e.target.value.trim().length < 2 ? "Type at least two characters." : "Searching…");
        }} placeholder="Search by SKU, product or fragrance" />
    </label>
    {info && <p role="status" className="text-xs">{info}</p>}
    <div className="max-h-52 divide-y divide-gray-100 overflow-y-auto">
      {results.map(p => <button className="flex w-full items-center justify-between gap-2 rounded-lg p-2 text-left hover:bg-violet-50"
        key={p.part} onClick={() => choose(p)}>
        <span><strong>{p.part}</strong> · {p.label}<small className="block">{p.brand}</small></span>
        {p.live && <span className="rounded bg-amber-50 p-1 text-xs text-amber-900">Live</span>}
      </button>)}
    </div>
  </div>;
}

type Outcome = { completed: string[]; failed: AIPhoto[]; notice: string; problem: string };
function Review({ review, trash, close, finish }: {
  review: ReviewState; trash: boolean; close: () => void; finish: (outcome: Outcome) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [action, setAction] = useState(review.action);
  const [product, setProduct] = useState<AIProduct>();
  const [acknowledge, setAcknowledge] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [broken, setBroken] = useState(false);
  const busy = progress !== null;
  const { photos } = review;
  const single = photos.length === 1 ? photos[0] : null;
  const ready = !busy && action && (action !== "product" || (product && (!product.live || acknowledge)))
    && (action !== "purge" || acknowledge)
    && (!(action === "move" || action === "product") || (!broken && photos.every(p => p.preview)));
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  async function run() {
    if (!ready || !action) return;
    setProgress(0);
    const completed: string[] = [];
    const failed: AIPhoto[] = [];
    let pending = 0, reused = 0, problem = "";
    // Each photo is independently confirmed, claimed and verified on the server.
    for (let i = 0; i < photos.length; i += 3) {
      await Promise.all(photos.slice(i, i + 3).map(async photo => {
        try {
          const result = await call("", { action, id: photo.id, confirmed: true, part: product?.part,
            liveConfirmed: !!product?.live && acknowledge, permanent: action === "purge" && acknowledge });
          completed.push(photo.id);
          if (result.pending) pending++;
          if (result.deduped) reused++;
        } catch (e) {
          failed.push(photo);
          problem ||= e instanceof Error ? e.message : "Refresh and try again.";
        }
        setProgress(n => (n ?? 0) + 1);
      }));
    }
    const outcome = { trash: " moved to Trash.", restore: " restored to AI Images.", purge: " removed from Trash.",
      move: " moved to the Image Library.", product: " moved to product " + product?.part + "." };
    const notice = !completed.length ? "" : counts(completed.length) + outcome[action]
      + (reused ? " Reused " + reused + " existing files." : "") + (pending ? " Storage cleanup is pending for " + pending + "." : "");
    finish({ completed, failed, notice, problem: failed.length ? counts(failed.length) + " could not be updated. " + problem : "" });
  }
  const title = single ? single.title : counts(photos.length) + " selected";
  const danger = action === "trash" || action === "purge";
  return <dialog ref={dialog} aria-labelledby="ai-review-title" onCancel={e => { e.preventDefault(); if (!busy) close(); }}
    className="fixed inset-0 m-auto max-h-[92dvh] w-[94vw] max-w-3xl overflow-y-auto rounded-3xl border-0 bg-white p-0 text-sm shadow-2xl backdrop:bg-slate-950/50">
    <header className="flex items-center gap-3 px-5 py-4">
      <div className="min-w-0 flex-1">
        <h2 id="ai-review-title" className="break-words text-lg font-semibold text-ink">{title}</h2>
        {single && <span className="text-xs text-ink-muted">{scope(single)} · {when(single)}</span>}
      </div>
      <button className={button} disabled={busy} aria-label="Close preview" onClick={close}><X size={16} /></button>
    </header>
    <div className={single ? "bg-gray-50" : "grid max-h-52 grid-cols-3 gap-2 overflow-auto bg-gray-50 p-3 sm:grid-cols-6"}>
      {photos.map(p => <figure key={p.id} className="min-w-0">
        {p.preview && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={single ? (action ? "max-h-[28dvh] w-full object-contain" : "max-h-[52dvh] w-full object-contain")
            : "aspect-square w-full rounded-lg bg-white object-contain"} src={p.preview} alt={p.title} onError={() => setBroken(true)} />
        )}
        {!single && <figcaption className="line-clamp-2 break-words text-xs" title={p.title}>{p.title}</figcaption>}
      </figure>)}
    </div>
    <div className="space-y-3 p-5 text-ink-secondary">
      {(broken || photos.some(p => !p.preview)) && <p role="alert">A preview is missing. Refresh and reselect before moving.</p>}
      {!action ? <>
        <p>{trash ? "Restore this photo or remove it permanently." : "Check the packaging, labels and colors before moving this photo."}</p>
        <div className="flex flex-wrap gap-2">
          <Actions trash={trash} choose={setAction} />
          <button className={button} onClick={close}>{trash ? "Keep in Trash" : "Keep in AI Images"}</button>
        </div>
      </> : <>
        <h3 className="font-semibold text-ink">{labels[action]} · {counts(photos.length)}</h3>
        {action === "product" && (!product ? <ProductPicker choose={setProduct} /> : <>
          <div className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 p-3">
            <span><strong>{product.part}</strong> · {product.label}<small className="block">{product.brand}</small></span>
            <button className={button} disabled={busy} onClick={() => { setProduct(undefined); setAcknowledge(false); }}>Change</button>
          </div>
          <p>Add as lifestyle photos to this SKU only. New photos have rep sharing off and won’t replace the primary photo. Anyone with a file link can view it. Existing files keep their settings.</p>
          {product.live && <label className="flex items-start gap-3 rounded-xl bg-amber-50 p-3 text-amber-950">
            <input type="checkbox" className="mt-1" disabled={busy} checked={acknowledge} onChange={e => setAcknowledge(e.target.checked)} />
            I understand shoppers may see these photos immediately on this live product.
          </label>}
        </>)}
        {action === "move" && <p>These photos will leave AI Images and become available in FMG’s image pickers. Anyone with the file link can view them. New files have rep sharing off. Existing copies keep their settings. Nothing gets published to a store.</p>}
        {action === "trash" && <p>Move to Trash for everyone who can see these photos? You can restore them from Trash.</p>}
        {action === "restore" && <p>Return the selected photos to AI Images. They will stay separate from product and library photos.</p>}
        {action === "purge" && <label className="flex items-center gap-3 rounded-xl bg-red-50 p-3 text-red-900">
          <input type="checkbox" disabled={busy} checked={acknowledge} onChange={e => setAcknowledge(e.target.checked)} />
          I understand that {counts(photos.length)} will be permanently deleted and cannot be restored.
        </label>}
        <div className="flex flex-wrap justify-end gap-2">
          <button className={button} disabled={busy} onClick={() => {
            if (review.action) close();
            else { setAction(undefined); setProduct(undefined); setAcknowledge(false); }
          }}>Cancel</button>
          <button disabled={!ready} onClick={() => void run()} className={danger
            ? "rounded-xl bg-red-700 px-4 py-2 font-semibold text-white disabled:opacity-40" : primary}>
            {busy ? "Processing " + progress + " of " + photos.length : action === "move" ? "Confirm move"
              : action === "product" ? "Move to " + (product?.part ?? "product") : action === "trash" ? "Move to Trash" : labels[action]}
          </button>
        </div>
      </>}
    </div>
  </dialog>;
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
  const [review, setReview] = useState<ReviewState>();
  const [view, setView] = useState<"images" | "trash">("images");
  const [selected, setSelected] = useState<AIPhoto[]>([]);
  const [problem, setProblem] = useState("");
  const trash = view === "trash";
  const items = gallery?.images ?? [];
  const picked = new Set(selected.map(p => p.id));
  const all = !!items.length && items.every(p => picked.has(p.id));
  function select(photos: AIPhoto[], add: boolean) {
    const ids = new Set(photos.map(p => p.id));
    setSelected(old => [...old.filter(p => !ids.has(p.id)), ...(add ? photos : [])]);
    setNotice(""); setProblem("");
  }
  function changeView(next: "images" | "trash") {
    setView(next); setQuery(""); setNeedle(""); setPage(0); setSelected([]); setGallery(undefined);
    setProblem(""); setNotice(""); setError("");
  }
  const [references, setReferences] = useState<LibraryImage[]>();
  const [opening, setOpening] = useState(false);
  const [studioError, setStudioError] = useState("");
  const reload = useCallback(() => setRefresh(r => r + 1), []);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query !== needle.trim()) { setQuery(needle.trim()); setPage(0); setSelected([]); setGallery(undefined); setProblem(""); }
    }, 250);
    return () => clearTimeout(timer);
  }, [needle, query]);

  useEffect(() => {
    if (!allowed) return;
    let live = true;
    setBusy(true);
    setError("");
    call("?" + new URLSearchParams({ page: String(page), q: query, view })).then((result: AIGallery) => {
      if (!live) return;
      if (page && !result.images.length) { setPage(0); return; }
      setGallery(result);
    }).catch(e => { if (live) { setGallery(undefined); setError(e.message); } })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [allowed, page, query, refresh, profile?.id, view]);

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
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">Higgsfield results stay here until you move them to the Image Library or a product.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link className={button} href="/marketing/assets"><ImageIcon size={16} /> Image Library</Link>
          {create}
        </div>
      </header>
      <div className="flex gap-1 border-b border-line">
        {(["images","trash"] as const).map(tab => <button key={tab} aria-pressed={view === tab} disabled={view === tab}
          className={"flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-medium " + (view === tab
            ? "border-violet-700 text-violet-800" : "border-transparent text-ink-muted hover:text-ink")} onClick={() => changeView(tab)}>
          {tab === "images" ? <><ImageIcon size={16} /> Images</> : <><Trash2 size={16} /> Trash</>}
        </button>)}
      </div>
      {problem && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{problem}</p>}
      {notice && <p role="status" className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><Check size={16} />{notice}</p>}
      {studioError && <p role="alert" className="text-sm text-red-800">{studioError}</p>}
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-line bg-white/80 px-3 py-2.5 sm:max-w-sm">
          <Search size={16} className="shrink-0 text-ink-muted" />
          <input type="search" aria-label="Search AI images" placeholder="Search by title or SKU" value={needle}
            maxLength={130} onChange={e => setNeedle(e.target.value)} className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        </label>
        {gallery && <span className="text-sm text-ink-muted">{gallery.count} {gallery.count === 1 ? "image" : "images"}</span>}
        {items.length > 0 && <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
          <input className="size-4 accent-violet-700" type="checkbox" checked={all} disabled={busy}
            onChange={e => select(items, e.target.checked)} />{pages > 1 ? "Select page" : "Select all"}
        </label>}
        <button className={button + " ml-auto"} disabled={busy} onClick={reload} aria-label="Refresh AI images">
          <RefreshCw size={15} className={busy ? "animate-spin" : ""} /><span className="hidden sm:inline">Refresh</span>
        </button>
      </div>
      {!!selected.length && <div className="sticky top-2 z-10 flex flex-wrap items-center gap-2 rounded-2xl border border-violet-200 bg-white p-3 text-sm shadow-md">
        <strong className="text-violet-900">{selected.length} selected</strong>
        <button className="mr-auto px-2 text-ink-muted underline" onClick={() => { setSelected([]); setProblem(""); }}>Clear</button>
        <Actions trash={trash} choose={action => setReview({
          photos: selected.map(p => items.find(i => i.id === p.id) ?? p), action,
        })} />
      </div>}
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {!gallery && busy && <p role="status" className="py-12 text-center text-ink-muted">Loading AI images…</p>}
      {gallery && !gallery.images.length && <section className="glass-card flex flex-col items-center gap-3 px-6 py-16 text-center">
        <span className="rounded-2xl bg-violet-100 p-4 text-violet-700"><Sparkles size={26} /></span>
        <h2 className="text-lg font-semibold text-ink">{query ? "No matching images" : trash ? "Trash is empty" : "No AI images yet"}</h2>
        <p className="max-w-md text-sm leading-relaxed text-ink-secondary">{query ? "Try a different title or SKU." : trash ? "Deleted AI images will appear here until restored or permanently deleted." :
          "Open Higgsfield, choose up to 10 reference photos and describe the scene. Generate 1–10 variations and review each one here."}</p>
        {query && <button className={button} onClick={() => setNeedle("")}>Clear search</button>}
      </section>}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {gallery?.images.map(photo => (
          <article key={photo.id} className={"glass-card relative min-w-0 overflow-hidden transition hover:shadow-lg " +
            (picked.has(photo.id) ? "ring-2 ring-violet-600" : "")}>
            <label className="absolute left-2 top-2 z-[1] grid size-9 cursor-pointer place-items-center rounded-xl bg-white/95 shadow-sm">
              <input aria-label={"Select " + photo.title} type="checkbox" checked={picked.has(photo.id)}
                onChange={e => select([photo], e.target.checked)} className="size-5 cursor-pointer accent-violet-700" />
            </label>
            <button onClick={() => setReview({ photos: [photo] })} className="group block w-full text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500">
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
          </article>
        ))}
      </div>
      {gallery && pages > 1 && <footer className="flex items-center justify-center gap-3 text-sm text-ink-secondary">
        <button className={button} disabled={!page || busy} aria-label="Previous page" onClick={() => setPage(p => p - 1)}><ChevronLeft size={16} /></button>
        Page {page + 1} of {pages}
        <button className={button} disabled={!gallery.hasMore || busy} aria-label="Next page" onClick={() => setPage(p => p + 1)}><ChevronRight size={16} /></button>
      </footer>}
      {review && <Review review={review} trash={trash} close={() => setReview(undefined)} finish={outcome => {
        const done = new Set(outcome.completed);
        setGallery(g => g && { ...g, images: g.images.filter(i => !done.has(i.id)) });
        setSelected(old => [...old.filter(i => !review.photos.some(p => p.id === i.id)), ...outcome.failed]);
        setNotice(outcome.notice); setProblem(outcome.problem); setReview(undefined); reload();
      }} />}
      {references && <HiggsfieldStudio images={references} picked={new Set<string>()}
        close={() => { setReferences(undefined); reload(); }}
        onArchived={() => { changeView("images"); reload(); }} />}
    </main>
  );
}
