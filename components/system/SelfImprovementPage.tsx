"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  Bug,
  Check,
  CircleCheck,
  ClipboardCopy,
  ExternalLink,
  Eraser,
  Gauge,
  Hammer,
  Lightbulb,
  ListPlus,
  Loader2,
  PackagePlus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import PageMeta from "@/components/PageMeta";
import SlideOver from "@/components/ui/SlideOver";
import { TableSkeleton } from "@/components/Skeletons";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { Idea, IdeaKind, IdeaStatus } from "@/lib/selfImprovement";

/**
 * Self Improvement (System, owner / admin).
 *
 * A list of ideas for making the portal better. Two reviewers fill it:
 *   • the daily review, which reads how the portal was used (where Sage fell
 *     short, open bug reports, the pages people ask about most);
 *   • Claude Code, which reads the code and the pages themselves.
 * A person decides: Approve (Claude Code builds it on its next run), Add to
 * Task List, or Dismiss. Nothing is changed without that.
 *
 * Reads and writes /api/self-improvement. Tables: migration 20261208000000.
 */

type Run = { ran_at: string; source: string; read: Record<string, number>; added: number; note: string | null };

const KIND: Record<IdeaKind, { label: string; icon: React.ReactNode }> = {
  bug: { label: "Something broken", icon: <Bug size={12} /> },
  speed: { label: "Speed", icon: <Gauge size={12} /> },
  clarity: { label: "Easier to use", icon: <Lightbulb size={12} /> },
  missing: { label: "Missing feature", icon: <PackagePlus size={12} /> },
  sage: { label: "Sage", icon: <Sparkles size={12} /> },
  cleanup: { label: "Tidy up", icon: <Eraser size={12} /> },
};

const STATUS: Record<IdeaStatus, { label: string; tone: string; icon: React.ReactNode }> = {
  new: { label: "To review", tone: "bg-amber-50 text-amber-800 ring-amber-600/20", icon: <Lightbulb size={12} /> },
  approved: { label: "Approved", tone: "bg-brand-50 text-brand-700 ring-brand-500/30", icon: <Check size={12} /> },
  building: { label: "Being built", tone: "bg-brand-50 text-brand-700 ring-brand-500/30", icon: <Hammer size={12} /> },
  done: { label: "Done", tone: "bg-emerald-50 text-emerald-700 ring-emerald-600/20", icon: <CircleCheck size={12} /> },
  dismissed: { label: "Dismissed", tone: "bg-white/80 text-ink-subtle ring-brand-900/12", icon: <X size={12} /> },
};

const EFFORT = { small: "Under an hour", medium: "A few hours", large: "A day or more" } as const;

type Show = "open" | IdeaStatus | "all";
const SHOW: { value: Show; label: string }[] = [
  { value: "open", label: "Open" },
  { value: "new", label: "To review" },
  { value: "approved", label: "Approved" },
  { value: "done", label: "Done" },
  { value: "dismissed", label: "Dismissed" },
  { value: "all", label: "All" },
];

const PILL = "inline-flex h-6 items-center gap-1 rounded-full px-2 text-[11px] font-semibold leading-none ring-1 ring-inset whitespace-nowrap";

async function api(method: "GET" | "POST" | "PATCH", body?: unknown) {
  const { data } = await supabaseBrowser().auth.getSession();
  const res = await fetch("/api/self-improvement", {
    method,
    headers: {
      Authorization: `Bearer ${data.session?.access_token ?? ""}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, json };
}

function when(iso: string): string {
  const d = new Date(iso);
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000);
  if (days <= 0) return `today at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  if (days === 1) return "yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function SelfImprovementPage() {
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [ready, setReady] = useState(true);
  const [lastRun, setLastRun] = useState<Run | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [show, setShow] = useState<Show>("open");
  const [openId, setOpenId] = useState<string | null>(null);
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const { ok, json } = await api("GET");
    if (!ok) {
      setError((json.error as string) ?? "The list couldn't be loaded. Try again.");
      setIdeas([]);
      return;
    }
    setError(null);
    setReady(json.ready !== false);
    setIdeas((json.ideas as Idea[]) ?? []);
    setLastRun((json.lastRun as Run) ?? null);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { open: 0, all: ideas?.length ?? 0 };
    for (const i of ideas ?? []) {
      c[i.status] = (c[i.status] ?? 0) + 1;
      if (i.status === "new" || i.status === "approved" || i.status === "building") c.open++;
    }
    return c;
  }, [ideas]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (ideas ?? []).filter((i) => {
      if (show === "open" && !["new", "approved", "building"].includes(i.status)) return false;
      if (show === "approved" && !["approved", "building"].includes(i.status)) return false;
      if (show !== "open" && show !== "all" && show !== "approved" && i.status !== show) return false;
      if (!q) return true;
      return [i.title, i.area, i.why, i.suggestion].some((t) => t.toLowerCase().includes(q));
    });
  }, [ideas, query, show]);

  const open = ideas?.find((i) => i.id === openId) ?? null;

  async function setStatus(idea: Idea, status: IdeaStatus) {
    setBusy(true);
    const before = ideas;
    setIdeas((prev) => (prev ?? []).map((i) => (i.id === idea.id ? { ...i, status } : i)));
    const { ok, json } = await api("PATCH", { id: idea.id, status });
    setBusy(false);
    if (!ok) {
      setIdeas(before);
      setError((json.error as string) ?? "The change couldn't be saved. Try again.");
    }
  }

  async function addTask(idea: Idea) {
    setBusy(true);
    const { ok, json } = await api("POST", { action: "task", id: idea.id });
    setBusy(false);
    if (!ok) {
      setError((json.error as string) ?? "The task couldn't be added. Try again.");
      return;
    }
    const taskId = json.taskId as string;
    setIdeas((prev) => (prev ?? []).map((i) => (i.id === idea.id ? { ...i, task_id: taskId } : i)));
  }

  async function reviewNow() {
    setReviewing(true);
    setNotice(null);
    const { ok, json } = await api("POST", { action: "review" });
    setReviewing(false);
    if (!ok && !json.note) {
      setError((json.error as string) ?? "The review couldn't run. Try again in a minute.");
      return;
    }
    setNotice(json.note as string);
    void load();
  }

  async function copyBrief(idea: Idea) {
    const text =
      idea.brief ||
      [`Improve ${idea.area || "the portal"}: ${idea.title}`, idea.suggestion, idea.why && `Why: ${idea.why}`]
        .filter(Boolean)
        .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setError("Your browser blocked copying. Select the brief and copy it by hand.");
    }
  }

  const loading = ideas === null;
  const readLine = lastRun
    ? lastRun.source === "code_review"
      ? `Claude Code reviewed the code ${when(lastRun.ran_at)}`
      : `Last reviewed ${when(lastRun.ran_at)}: read ${lastRun.read.sageMisses ?? 0} Sage question${
          lastRun.read.sageMisses === 1 ? "" : "s"
        } that fell short, ${lastRun.read.bugReports ?? 0} open bug report${lastRun.read.bugReports === 1 ? "" : "s"} and ${
          lastRun.read.busyPages ?? 0
        } busy page${lastRun.read.busyPages === 1 ? "" : "s"}`
    : "Not reviewed yet";

  return (
    <div className="px-4 md:px-8 py-4 md:py-5 space-y-3">
      <PageMeta title="Self Improvement" description="A daily review of the portal: what could be better, for you to approve or dismiss." />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] max-w-[420px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ideas or pages…"
            aria-label="Search ideas"
            className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
          />
        </div>
        <div className="glass-seg shrink-0" role="group" aria-label="Which ideas">
          {SHOW.map((s) => (
            <button key={s.value} type="button" className="glass-btn" aria-pressed={show === s.value} onClick={() => setShow(s.value)}>
              {s.label}
              {s.value !== "all" && (counts[s.value === "approved" ? "approved" : s.value] ?? 0) > 0 ? (
                <span className="tabular-nums opacity-60">
                  {s.value === "approved" ? (counts.approved ?? 0) + (counts.building ?? 0) : counts[s.value]}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button type="button" onClick={reviewNow} disabled={reviewing || !ready} className="glass-btn glass-btn-primary">
            <RefreshCw size={14} className={reviewing ? "animate-spin" : "icon-spin"} />
            {reviewing ? "Reviewing…" : "Review now"}
          </button>
        </div>
      </div>

      <p className="text-xs text-ink-muted">
        {readLine}
        {lastRun?.note ? `. ${lastRun.note}` : "."} It runs by itself every morning.
      </p>

      {notice && (
        <div role="status" className="sales-settle flex items-start justify-between gap-3 rounded-xl border border-brand-500/20 bg-brand-50 px-4 py-2.5 text-sm text-brand-800">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="shrink-0 text-brand-600 hover:text-brand-800">
            <X size={14} />
          </button>
        </div>
      )}
      {error && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="shrink-0 hover:text-red-900">
            <X size={14} />
          </button>
        </div>
      )}
      {!ready && !error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Self Improvement isn&apos;t set up in the database yet, so nothing can be saved. Blake needs to run the database
          update (migration 20261208000000), then come back and click Review now.
        </div>
      )}

      {/* The list */}
      <div className="glass-card overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="glass-table-head">
            <tr className="text-left text-[10px] font-medium uppercase tracking-wider text-ink-subtle">
              <th className="px-5 py-2.5 font-medium">Idea</th>
              <th className="px-3 py-2.5 font-medium">Where</th>
              <th className="px-3 py-2.5 font-medium">Kind</th>
              <th className="px-3 py-2.5 font-medium">Work</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium">Found</th>
            </tr>
          </thead>
          {loading ? (
            <TableSkeleton cols={6} rows={6} />
          ) : (
            <tbody key={`${show}|${query}`} className="rows-settle">
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm text-ink-muted">
                    {ideas!.length === 0
                      ? ready
                        ? "No ideas yet. Click Review now, or wait for tomorrow morning's review."
                        : "Nothing to show yet."
                      : "No ideas match. Try another filter."}
                  </td>
                </tr>
              )}
              {filtered.map((i) => (
                <tr
                  key={i.id}
                  onClick={() => setOpenId(i.id)}
                  className="cursor-pointer border-t border-brand-900/6 align-top transition hover:bg-white/60"
                >
                  <th scope="row" className="max-w-[520px] px-5 py-3 text-left font-normal">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenId(i.id);
                      }}
                      className={clsx(
                        "rounded-sm text-left text-sm font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/60",
                        i.status === "dismissed" || i.status === "done" ? "text-ink-subtle" : "text-ink",
                      )}
                    >
                      {i.title}
                    </button>
                    {i.why ? <div className="mt-0.5 line-clamp-2 text-xs leading-5 text-ink-muted">{i.why}</div> : null}
                  </th>
                  <td className="px-3 py-3 text-xs text-ink-muted">{i.area || "Whole portal"}</td>
                  <td className="px-3 py-3">
                    <span className={clsx(PILL, "bg-white/80 text-ink-muted ring-brand-900/12")}>
                      {KIND[i.kind]?.icon}
                      {KIND[i.kind]?.label ?? i.kind}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-muted whitespace-nowrap">{EFFORT[i.effort] ?? i.effort}</td>
                  <td className="px-3 py-3">
                    <span className={clsx(PILL, STATUS[i.status].tone)}>
                      {STATUS[i.status].icon}
                      {STATUS[i.status].label}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs text-ink-muted whitespace-nowrap">
                    {when(i.created_at)}
                    <div className="text-[11px] text-ink-subtle">{i.source === "code_review" ? "Code review" : "Daily review"}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      {!loading && ideas!.length > 0 && (
        <p className="text-xs text-ink-subtle tabular-nums">
          Showing {filtered.length} of {ideas!.length}
        </p>
      )}

      {/* One idea */}
      <SlideOver open={!!open} onClose={() => setOpenId(null)} widthClass="max-w-[560px]">
        {open && (
          <div className="flex h-full flex-col">
            <header className="flex items-start justify-between gap-3 border-b border-brand-900/8 bg-gradient-to-b from-brand-50/80 to-white px-6 py-4">
              <div className="min-w-0">
                <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                  <span className={clsx(PILL, STATUS[open.status].tone)}>
                    {STATUS[open.status].icon}
                    {STATUS[open.status].label}
                  </span>
                  <span className={clsx(PILL, "bg-white/80 text-ink-muted ring-brand-900/12")}>
                    {KIND[open.kind]?.icon}
                    {KIND[open.kind]?.label}
                  </span>
                </div>
                <h2 className="text-lg font-semibold leading-snug text-ink">{open.title}</h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  {open.area || "Whole portal"} · {EFFORT[open.effort]} · found {when(open.created_at)}
                  {open.decided_by_name && open.status !== "new" ? ` · ${STATUS[open.status].label.toLowerCase()} by ${open.decided_by_name}` : ""}
                </p>
              </div>
              <button type="button" onClick={() => setOpenId(null)} aria-label="Close" className="rounded-xl p-2 text-ink-subtle transition hover:bg-brand-50 hover:text-ink">
                <X size={18} />
              </button>
            </header>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-sm leading-6 text-ink">
              {open.why && (
                <section>
                  <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">What was seen</h3>
                  <p className="whitespace-pre-wrap">{open.why}</p>
                </section>
              )}
              {open.suggestion && (
                <section>
                  <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">The change</h3>
                  <p className="whitespace-pre-wrap">{open.suggestion}</p>
                </section>
              )}
              {open.result_url || open.result_note ? (
                <section className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3">
                  <h3 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">What was built</h3>
                  {open.result_note ? <p className="whitespace-pre-wrap text-emerald-900">{open.result_note}</p> : null}
                  {open.result_url ? (
                    <a href={open.result_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-sm font-medium text-emerald-800 underline underline-offset-2">
                      Open the change <ExternalLink size={12} />
                    </a>
                  ) : null}
                </section>
              ) : null}
              {open.brief && (
                <section>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">Brief for Claude Code</h3>
                    <button type="button" onClick={() => copyBrief(open)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-brand-600 transition hover:bg-brand-50 hover:text-brand-700">
                      {copied ? <Check size={12} /> : <ClipboardCopy size={12} />}
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-brand-900/8 bg-brand-50/40 px-3.5 py-3 font-sans text-xs leading-5 text-ink-secondary">
                    {open.brief}
                  </pre>
                </section>
              )}
            </div>

            <footer className="flex flex-wrap items-center gap-2 border-t border-brand-900/8 px-6 py-3.5">
              {open.status === "new" && (
                <>
                  <button type="button" disabled={busy} onClick={() => setStatus(open, "approved")} className="glass-btn glass-btn-primary">
                    {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                    Approve
                  </button>
                  <button type="button" disabled={busy} onClick={() => setStatus(open, "dismissed")} className="glass-btn">
                    <X size={14} />
                    Dismiss
                  </button>
                </>
              )}
              {(open.status === "approved" || open.status === "building") && (
                <button type="button" disabled={busy} onClick={() => setStatus(open, "done")} className="glass-btn glass-btn-primary">
                  <CircleCheck size={14} />
                  Mark done
                </button>
              )}
              {open.status !== "new" && open.status !== "building" && (
                <button type="button" disabled={busy} onClick={() => setStatus(open, "new")} className="glass-btn">
                  <RotateCcw size={14} />
                  Back to review
                </button>
              )}
              {open.task_id ? (
                <Link href={`/task-list/${open.task_id}`} className="glass-btn ml-auto">
                  <ExternalLink size={14} />
                  Open its task
                </Link>
              ) : (
                <button type="button" disabled={busy} onClick={() => addTask(open)} className="glass-btn ml-auto">
                  <ListPlus size={14} />
                  Add to Task List
                </button>
              )}
            </footer>
          </div>
        )}
      </SlideOver>
    </div>
  );
}
