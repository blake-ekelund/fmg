"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, Check, KeyRound, Loader2, Sparkles, X } from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import Link from "next/link";
import { isReference, MAX_REFERENCES, MAX_VARIATIONS, ratios, type AIPhoto, type BatchProgress, type Connection, type Scope, type StudioState } from "@/lib/images/higgsfield";
import type { LibraryImage } from "./types";
import { displayName } from "./format";

const input = "mt-1.5 w-full rounded-xl border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-100";
const primary = "glass-btn glass-btn-primary disabled:opacity-50 disabled:cursor-not-allowed";
const secondary = "glass-btn disabled:opacity-50";
const scopeName = (s: Scope) => s === "personal" ? "My connection" : "FMG shared";
const usage = (c: Connection) => Math.max(0, c.limit - c.used) + " of " + c.limit + " left today";

async function request(body?: object, signal?: AbortSignal) {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Sign in to FMG again.");
  const res = await fetch("/api/images/higgsfield", {
    method: body ? "POST" : "GET", cache: "no-store", signal,
    headers: { Authorization: "Bearer " + data.session.access_token, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail.error || "Could not open Higgsfield. Refresh the connection.");
  }
  return res;
}

async function status(body?: object): Promise<StudioState> {
  return (await request(body)).json();
}

function Account({ scope, current, editable, onChange }: {
  scope: Scope; current: Connection | null; editable: boolean;
  onChange: (body: Record<string, unknown>) => void;
}) {
  const [mode, setMode] = useState<"connect" | "limit" | "disconnect" | null>(null);
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const fields = { action: mode, scope, tag: current?.tag ?? null };
    if (mode === "disconnect") return onChange(fields);
    const limit = Number(form.get("limit"));
    if (mode === "limit") return onChange({ ...fields, limit });
    const keyId = String(form.get("keyId")).trim();
    const secret = String(form.get("secret")).trim();
    e.currentTarget.reset();
    onChange({ ...fields, limit, keyId, secret });
  }
  if (!editable && !current) return null;
  return (
    <section className="rounded-2xl border border-gray-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-gray-900">{scopeName(scope)}</h3>
          <p className="text-xs text-gray-500">{current ? usage(current) : "Not connected"}</p>
        </div>
        {editable && !mode && (
          <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-violet-700">
            {current && <button onClick={() => setMode("limit")}>Change limit</button>}
            <button className={secondary} onClick={() => setMode("connect")}>{current ? "Replace" : "Connect"}</button>
            {current && <button className="text-red-700" onClick={() => setMode("disconnect")}>Disconnect</button>}
          </div>
        )}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-gray-600">{scope === "team"
        ? "Owners, admins and marketing staff share this API balance and daily limit."
        : "Only you can use this key in FMG. It takes priority over the shared account."}</p>
      {mode && <form onSubmit={submit} autoComplete="off" className="mt-4 space-y-3 text-sm">
        {current && mode !== "limit" && <p className="rounded-lg bg-amber-50 p-3 text-amber-900">
          This will interrupt previews using this key. Submitted requests may still be billed.
        </p>}
        {mode === "connect" && <>
          <label className="block">Higgsfield API key ID
            <input type="password" name="keyId" className={input} autoComplete="new-password" spellCheck={false} required minLength={6} maxLength={512} />
          </label>
          <label className="block">Higgsfield API key secret
            <input type="password" name="secret" className={input} autoComplete="new-password" spellCheck={false} required minLength={6} maxLength={512} />
          </label>
          <p className="text-xs text-gray-600">FMG verifies upload access without sending a photo or generating an image. Keys are encrypted on the server.</p>
        </>}
        {mode !== "disconnect" && <label className="block">Daily image request limit
          <input className={input} type="number" name="limit" defaultValue={current?.limit ?? 10} min={1} max={10000} required />
        </label>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primary}>{mode === "disconnect" ? "Confirm disconnect" : mode === "limit" ? "Save limit" : "Verify and connect"}</button>
          <button type="button" className={secondary} onClick={() => setMode(null)}>Cancel</button>
        </div>
      </form>}
    </section>
  );
}

function References({ images, selected, set }: { images: LibraryImage[]; selected: string[]; set: (paths: string[]) => void }) {
  const [search, setSearch] = useState("");
  const [size, setSize] = useState(24);
  const needle = search.toLowerCase().trim();
  const eligible = images.filter(i => i.source !== "unsplash" && isReference(i.path));
  const filtered = eligible.filter(i => !selected.includes(i.path) &&
    [i.path, i.title, i.productPart, i.altText, i.description].join(" ").toLowerCase().includes(needle));
  const visible = [...selected.map(p => eligible.find(i => i.path === p)).filter((i): i is LibraryImage => !!i),
    ...filtered.slice(0, size)];
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-900">Reference photos</h3>
        <span className="text-xs text-gray-500">{selected.length} of {MAX_REFERENCES} selected</span>
      </div>
      <input type="search" aria-label="Search reference photos" placeholder="Search by SKU, name or file" value={search}
        className={input} onChange={e => { setSearch(e.target.value); setSize(24); }} />
      <div className="mt-3 grid max-h-64 grid-cols-3 gap-2 overflow-y-auto p-1 sm:max-h-96">
        {visible.map(i => {
          const on = selected.includes(i.path);
          const title = [i.productPart, displayName(i)].filter(Boolean).join(" · ");
          return (
            <button key={i.path} type="button" title={title} aria-pressed={on} disabled={!on && selected.length >= MAX_REFERENCES}
              className={"relative min-w-0 rounded-xl p-1 text-left disabled:opacity-40 " + (on ? "bg-violet-50 ring-2 ring-violet-600" : "hover:bg-gray-100")}
              onClick={() => set(on ? selected.filter(p => p !== i.path) : [...selected, i.path])}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={i.url} alt="" className="aspect-square w-full rounded-lg bg-gray-50 object-contain" loading="lazy" />
              {on && <span aria-hidden="true" className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-violet-600 text-xs font-bold text-white">{selected.indexOf(i.path) + 1}</span>}
              <span className="mt-1 block truncate text-xs text-gray-700">{title}</span>
            </button>
          );
        })}
        {!filtered.length && !selected.length && <p className="col-span-full py-5 text-gray-500">
          {needle ? "No matching references." : "Upload a JPEG, PNG or WebP to the Image Library first."}
        </p>}
        {filtered.length > size && <button className={secondary + " col-span-full"} onClick={() => setSize(n => n + 36)}>Show more</button>}
      </div>
    </div>
  );
}

type Props = { images: LibraryImage[]; picked: Set<string>; close: () => void; onArchived?: () => void; initial?: Brief & { ratio: string; count?: number } };
type Brief = { title: string; prompt: string };
const blank = { title: "", prompt: "" };

// Track manual changes independently. A slow reply for an earlier selection
// must never overwrite the current draft, even if the request cannot be aborted.
function useSageBrief(photos: string[], ratio: string, enabled: boolean, initial?: Brief) {
  const [draft, setDraft] = useState<Brief>(initial ?? blank);
  const [suggestion, setSuggestion] = useState<Brief>();
  const [waiting, setWaiting] = useState(!initial && photos.length > 0);
  const [failure, setFailure] = useState("");
  const [revision, setRevision] = useState(0);
  const manual = useRef({ title: !!initial?.title, prompt: !!initial?.prompt });
  const cache = useRef(new Map<string, Brief>());
  const key = JSON.stringify([photos, ratio]);
  const active = enabled && photos.length > 0;
  useEffect(() => {
    if (!active || (initial && !revision)) return;
    const abort = new AbortController();
    const apply = (next: Brief) => {
      if (abort.signal.aborted) return;
      cache.current.set(key, next);
      setFailure("");
      setSuggestion(next);
      const keep = { ...manual.current };
      setDraft(old => ({ title: keep.title ? old.title : next.title, prompt: keep.prompt ? old.prompt : next.prompt }));
      setWaiting(false);
    };
    const cached = cache.current.get(key);
    const timer = setTimeout(async () => {
      if (cached) { apply(cached); return; }
      try {
        const result = await request({ action: "draft", photos, ratio }, abort.signal);
        apply(await result.json());
      } catch (e) {
        if (abort.signal.aborted) return;
        setWaiting(false);
        setFailure(e instanceof Error ? e.message : "Sage could not draft this scene.");
      }
    }, cached ? 0 : 1100);
    return () => { abort.abort(); clearTimeout(timer); };
  }, [active, key, photos, ratio, revision, initial]);
  function edit(field: keyof Brief, value: string) {
    manual.current[field] = true;
    setDraft(old => ({ ...old, [field]: value }));
  }
  function reset(next: string[]) {
    const keep = { ...manual.current };
    setSuggestion(undefined); setFailure(""); setWaiting(next.length > 0 && (!initial || !!revision));
    setDraft(old => ({ title: keep.title ? old.title : "", prompt: keep.prompt ? old.prompt : "" }));
  }
  const different = suggestion && (suggestion.prompt !== draft.prompt || suggestion.title !== draft.title);
  const controls = <div className="rounded-xl bg-violet-50 px-3 py-2.5 text-xs leading-relaxed text-violet-950">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {waiting ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
      <span className="font-semibold" role="status">{!active ? "Sage" : waiting ? "Sage is reviewing your references…"
        : failure ? "Sage draft unavailable" : different ? "Your edits are preserved" : initial && !revision ? "Studio brief" : "Drafted by Sage"}</span>
      {active && !waiting && <button type="button" className="ml-auto font-semibold underline underline-offset-2"
        onClick={() => { cache.current.delete(key); setWaiting(true); setFailure(""); setRevision(n => n + 1); }}>{failure ? "Retry" : "New idea"}</button>}
    </div>
    {!active && <p>Choose reference photos and Sage will draft an editable title and scene. Select the main product first.</p>}
    {failure && <p>{failure}</p>}
    {different && <details className="mt-1">
      <summary className="cursor-pointer font-medium">Compare Sage’s suggestion</summary>
      <p className="my-1 font-semibold">{suggestion.title}</p><p className="whitespace-pre-line">{suggestion.prompt}</p>
      <button type="button" className={secondary + " mt-2"} onClick={() => {
        manual.current = { title: false, prompt: false }; setDraft(suggestion);
      }}>Replace my edits with this draft</button>
    </details>}
  </div>;
  return { ...draft, controls, edit, reset, waiting };
}

export default function HiggsfieldStudio({ images, picked, close, onArchived, initial }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<StudioState>();
  const [busy, setBusy] = useState("Loading connections…");
  const [error, setError] = useState("");
  const [account, setAccount] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ratio, setRatio] = useState(initial?.ratio ?? "1:1");
  const [count, setCount] = useState(initial?.count ?? 1);
  const [confirmBatch, setConfirmBatch] = useState(false);
  const [finished, setFinished] = useState<{ batch: BatchProgress; images: AIPhoto[] }>();
  const estimate = "$" + (count / 100).toFixed(2);
  const [photos, setPhotos] = useState<string[]>(() => {
    const paths = [...picked].filter(isReference);
    return paths.length <= MAX_REFERENCES ? paths : [];
  });
  const [preview, setPreview] = useState<AIPhoto>();
  const pending = useRef(false);
  const active = state?.personal ?? state?.team;
  const remaining = active ? Math.max(0, active.limit - active.used) : 0;
  const job = state?.job;
  const settings = account || (!!state && !active && !job);
  const sage = useSageBrief(photos, ratio, !!active && !settings && !job && !preview && !finished && !confirmBatch, initial);
  const { title, prompt } = sage;

  useEffect(() => {
    const dialog = ref.current!;
    let live = true;
    dialog.showModal();
    status().then(s => { if (live) setState(s); })
      .catch(e => { if (live) setError(e.message); })
      .finally(() => { if (live) setBusy(""); });
    return () => { live = false; dialog.close(); };
  }, []);

  async function perform(label: string, fn: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(label); setError("");
    try { await fn(); } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to finish this step.");
      try { setState(await status()); } catch { /* keep the saved request visible */ }
    } finally {
      pending.current = false; setBusy("");
    }
  }
  function change(body: Record<string, unknown>) {
    void perform(body.action === "connect" ? "Checking upload access…" : "Updating…", async () => {
      setState(await status(body));
      setAccount(false);
    });
  }
  async function progress(id: string, multiple: boolean) {
    for (let turn = 0; turn < 34; turn++) {
      if (!ref.current?.open) return;
      const res = await request({ action: multiple ? "advanceBatch" : "advance", id });
      const { stage, image, batch, images: results } = await res.json();
      if (stage === "finished") {
        if (ref.current?.open) {
          setFinished({ batch, images: results });
          onArchived?.();
        }
        return;
      }
      if (stage === "archived") {
        if (ref.current?.open) {
          setPreview(image);
          onArchived?.();
        }
        return;
      }
      if (stage === "failed") throw new Error("Higgsfield declined or could not complete this image. Review the brief and references.");
      setState(s => s?.job ? { ...s, job: { ...s.job, stage, batch } } : s);
      if (stage === "poll") {
        setBusy(batch ? "Waiting for your images…" : "Waiting for your image…");
        await new Promise(resolve => setTimeout(resolve, 3000));
      } else setBusy(batch ? "Submitting variations…" : "Submitting your image…");
    }
    setError("Still processing. Use Resume to check this request again.");
  }
  function generate() {
    if (count > 1 && !confirmBatch) { setConfirmBatch(true); return; }
    setConfirmBatch(false);
    void perform("Preparing references…", async () => {
      const id = crypto.randomUUID();
      const first = images.find(i => i.path === photos[0]);
      const name = title.trim() || (first ? [first.productPart, displayName(first)].filter(Boolean).join(" · ") : "");
      const next = await status({ action: "start", id, prompt, photos, ratio, title: name, tag: active?.tag,
        count, confirmedCount: count > 1 && confirmBatch ? count : undefined });
      setState(next);
      if (next.job?.id === id) await progress(id, !!next.job.batch);
    });
  }
  function dismiss() {
    if (!job) return;
    void perform("Closing request…", async () => {
      setState(await status({ action: "dismiss", id: job.id, batch: !!job.batch }));
      setPreview(undefined); setConfirmEnd(false);
    });
  }
  return (
    <dialog ref={ref} aria-labelledby="higgsfield-title"
      onCancel={e => { e.preventDefault(); if (!busy || job) close(); }}
      className="fixed inset-0 m-auto max-h-[92dvh] w-[94vw] max-w-4xl overflow-y-auto rounded-3xl border-0 bg-white p-0 text-sm text-gray-700 shadow-2xl backdrop:bg-slate-950/40">
      <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-gray-100 bg-white px-5 py-4">
        <span className="rounded-xl bg-violet-100 p-2.5 text-violet-700"><Sparkles size={20} /></span>
        <div className="min-w-0 flex-1">
          <h2 id="higgsfield-title" className="text-lg font-semibold text-gray-950">Higgsfield Studio</h2>
          <p className="text-xs text-gray-500">Muse Image 2.0 Edit · 1K</p>
        </div>
        {active && !settings && !job && !preview && !confirmBatch && <button className={secondary} disabled={!!busy} onClick={() => setAccount(true)}>
          <KeyRound size={15} /> Manage
        </button>}
        <button aria-label="Close Higgsfield" className="rounded-lg p-2 hover:bg-gray-100" disabled={!!busy && !job} onClick={close}><X size={19} /></button>
      </div>
      {busy && <p role="status" className="flex items-center justify-center gap-2 bg-violet-50 p-3 text-violet-800"><Loader2 size={16} className="animate-spin" />{busy}</p>}
      {error && <div role="alert" className="mx-5 mt-4 rounded-xl bg-red-50 p-3 text-red-800">{error}</div>}
      <fieldset disabled={!!busy} className="min-w-0 p-5 sm:p-6">
        {!state ? error && <button className={secondary} onClick={() => void perform("Refreshing…", async () => setState(await status()))}>Retry</button>
        : settings ? (
          <div className="mx-auto max-w-xl space-y-4">
            {active && <button className={secondary} onClick={() => { setAccount(false); setError(""); }}><ArrowLeft size={14} /> Back to studio</button>}
            <h3 className="text-lg font-semibold text-gray-900">{active ? "Connections" : "Connect Higgsfield"}</h3>
            {!state.ready ? <p>FMG’s secure storage needs configuration before you can connect.</p> : <>
              <p>Use your key ID and secret from the <a className="font-medium text-violet-700 underline" href="https://console.higgsfield.ai" target="_blank" rel="noopener noreferrer">Higgsfield API console</a>.</p>
              {(["team", "personal"] as const).map(s => <Account key={s + (state[s]?.tag ?? "") + state[s]?.limit} scope={s}
                current={state[s]} editable={s === "personal" || state.manageTeam} onChange={change} />)}
              <p className="text-xs text-gray-500">Limits reset at midnight UTC. Each accepted request reserves one slot, including failed or discarded images.</p>
            </>}
          </div>
        ) : finished ? (
          <div className="space-y-4">
            <h3 className="text-base font-semibold text-gray-950">{finished.batch.saved} of {finished.batch.total} saved to AI Images</h3>
            {finished.batch.failed > 0 && <p className="text-amber-800">{finished.batch.failed} could not be completed. FMG did not start replacements.</p>}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {finished.images.map(photo => <figure key={photo.id} className="min-w-0">
                {photo.preview && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={photo.preview} alt={photo.title} className="aspect-square w-full rounded-xl bg-gray-50 object-contain" />
                )}
                <figcaption className="mt-1 break-words text-xs">{photo.title}</figcaption>
              </figure>)}
            </div>
            <p>Review each result separately in AI Images. Only the ones you move will appear in the Image Library.</p>
            <div className="flex flex-wrap gap-2">
              <Link className={primary} href="/marketing/ai-images" onClick={close}>View AI Images</Link>
              <button className={secondary} onClick={close}>Done</button>
            </div>
          </div>
        ) : preview ? (
          <div className="mx-auto max-w-xl space-y-4">
            {preview.preview && (
              // eslint-disable-next-line @next/next/no-img-element
              <img className="max-h-[44dvh] w-full rounded-2xl bg-gray-50 object-contain" src={preview.preview} alt={preview.title} />
            )}
            <h3 className="flex items-center gap-2 font-semibold text-emerald-800"><Check size={17} /> Saved to AI Images</h3>
            <p>{preview.title} stays here until you choose to move it to the Image Library.</p>
            <div className="flex flex-wrap gap-2">
              <Link className={primary} href="/marketing/ai-images" onClick={close}>View AI Images</Link>
              <button className={secondary} onClick={close}>Done</button>
            </div>
          </div>
        ) : job ? (
          <div className="mx-auto max-w-xl space-y-4">
              <h3 className="font-semibold text-gray-900">{scopeName(job.scope)} · {job.stage === "ready" ? "Review your photo" : "Image request"}</h3>
              {job.batch && <div className="space-y-2" role="status">
                <p>{job.batch.total - job.batch.remaining} of {job.batch.total} submitted · {job.batch.saved} saved · {job.batch.failed} failed</p>
                <progress aria-label="Batch completed" className="w-full accent-violet-600" max={job.batch.total} value={job.batch.saved + job.batch.failed} />
              </div>}
              <p>{job.stage === "poll" || job.stage === "ready"
                ? "Submission complete. FMG will save finished images to AI Images, even if you close this window."
                : "Keep this window open until the request is submitted. If you leave, reopen Higgsfield and resume."}</p>
            {confirmEnd ? <>
              <p>Stop tracking unfinished images? Saved images will stay in AI Images. Submitted requests may still be billed.</p>
              <div className="flex flex-wrap gap-2"><button className={secondary} onClick={() => setConfirmEnd(false)}>Keep request</button>
                <button className={primary} onClick={dismiss}>Discard request</button></div>
            </> : <div className="flex flex-wrap gap-2">
              <button className={primary} onClick={() => void perform("Checking request…", () => progress(job.id, !!job.batch))}>Resume request</button>
              <button className={secondary} onClick={() => setConfirmEnd(true)}>Discard</button>
            </div>}
          </div>
        ) : confirmBatch && active ? (
          <div className="mx-auto max-w-md space-y-4 py-3">
            <h3 className="text-lg font-semibold text-gray-950">Generate {count} variations?</h3>
            <p>Higgsfield will receive {photos.length} reference {photos.length === 1 ? "photo" : "photos"} and the same scene direction for {count} separate {ratio} images.</p>
            <p className="rounded-xl bg-violet-50 p-3 text-violet-950">{scopeName(active.scope)} · Estimated {estimate} total · {count} of {remaining} available daily slots</p>
            <p>Keep the studio open until all requests are submitted. Each result stays in AI Images for review.</p>
            <div className="flex flex-wrap gap-2">
              <button className={secondary} onClick={() => setConfirmBatch(false)}>Back to edit</button>
              <button disabled={count > remaining} className={primary} onClick={generate}>Generate {count} images</button>
            </div>
          </div>
        ) : active && (
          <div className="grid min-w-0 gap-6 md:grid-cols-2">
            <References images={images} selected={photos} set={next => { sage.reset(next); setPhotos(next); }} />
            <div className="min-w-0 space-y-4">
              <p className="text-xs font-semibold text-violet-700">{scopeName(active.scope)} · {usage(active)}</p>
              {sage.controls}
              <label className="block font-semibold">Image title <span className="font-normal text-gray-500">(optional)</span>
                <input value={title} onChange={e => sage.edit("title", e.target.value)} className={input + " font-normal"} maxLength={130} placeholder="Sage will suggest a title" />
              </label>
              <label className="block font-semibold">Scene and brand direction
                <textarea value={prompt} onChange={e => sage.edit("prompt", e.target.value)} rows={6} maxLength={2000} className={input + " font-normal"}
                  placeholder="On a warm limestone counter with soft morning light and fresh eucalyptus. Leave space on the left for copy." />
              </label>
              <div className="grid grid-cols-2 gap-3">
              <label className="block font-semibold">Aspect ratio
                <select value={ratio} className={input + " font-normal"} onChange={e => { sage.reset(photos); setRatio(e.target.value); }}>
                  {ratios.map(r => <option key={r}>{r}</option>)}
                </select>
              </label>
              <label className="block font-semibold">Images to create
                <select className={input + " font-normal"} value={count} onChange={e => setCount(Number(e.target.value))}>
                  {Array.from({ length: MAX_VARIATIONS }, (_, i) => i + 1).map(n =>
                    <option key={n} value={n} disabled={n > remaining}>{n} {n === 1 ? "image" : "images"}</option>)}
                </select>
              </label>
              </div>
              <p className="rounded-xl bg-violet-50 p-3 text-xs leading-relaxed text-violet-950">
                <strong>Estimated {estimate} total</strong> · {count === 1 ? "1 paid image" : count + " paid variations of the same scene"}. Higgsfield receives the selected photos and instructions. Use only approved FMG photos. Results stay in AI Images.
              </p>
              <button className={primary + " w-full"} disabled={!photos.length || !prompt.trim() || count > remaining || !state.ready} onClick={generate}>
                <Sparkles size={16} /> {!remaining ? "Daily limit reached" : count > remaining ? "Choose fewer images" : count > 1 ? "Review " + count + " variations" : "Generate with Higgsfield"}
              </button>
            </div>
          </div>
        )}
      </fieldset>
    </dialog>
  );
}
