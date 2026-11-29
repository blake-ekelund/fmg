"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Archive,
  ArrowUpRight,
  Bug,
  Check,
  Loader2,
  MessageSquare,
  Quote,
  RotateCcw,
  Search,
  Star,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { NEGATIVE_TAGS, PERSONALITY_TAGS } from "@/lib/storefrontFeedback";

type Status = "new" | "reviewed" | "actioned" | "archived";

type Feedback = {
  id: string;
  store: "sassy" | "ni";
  ux_rating: number | null;
  personality_tags: string[] | null;
  personality: string | null;
  had_issues: boolean | null;
  issues: string | null;
  recommendations: string | null;
  name: string | null;
  email: string | null;
  consent_publish: boolean;
  code: string | null;
  source: string | null;
  status: Status;
  internal_note: string | null;
  created_at: string;
};

async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const PAGE_SIZE = 20;

type TabKey = "all" | Status | "bugs" | "quotes";
const TABS: { key: TabKey; label: string }[] = [
  { key: "new", label: "To read" },
  { key: "bugs", label: "Reported a problem" },
  { key: "quotes", label: "Testimonials" },
  { key: "reviewed", label: "Read" },
  { key: "actioned", label: "Done" },
  { key: "archived", label: "Archived" },
  { key: "all", label: "All" },
];

/* The stored statuses keep their names; these are the words people see. */
const STATUS_LABEL: Record<Status, string> = {
  new: "To read",
  reviewed: "Read",
  actioned: "Done",
  archived: "Archived",
};

const STATUS_CHIP: Record<Status, string> = {
  new: "bg-warning-soft text-warning border-warning/20",
  reviewed: "bg-surface-sunken text-ink-secondary border-line",
  actioned: "bg-positive-soft text-positive border-positive/20",
  archived: "bg-surface-sunken text-ink-muted border-line",
};

type SortKey = "newest" | "oldest" | "lowest" | "highest";

const STORE_LABEL: Record<Feedback["store"], string> = { sassy: "Sassy", ni: "NI" };

/** The line worth quoting: what they said about the store, else what they'd change. */
function quoteOf(r: Feedback): string | null {
  return r.personality?.trim() || r.recommendations?.trim() || null;
}

/** "3 hours ago", "Yesterday", "Nov 12" — the exact time is in the tooltip. */
function ago(iso: string): string {
  const then = new Date(iso);
  const mins = Math.floor((Date.now() - then.getTime()) / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  return then.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    ...(then.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }),
  });
}

function Stars({ rating }: { rating: number | null }) {
  if (!rating) return <span className="text-xs text-ink-subtle">No rating</span>;
  return (
    <span className="inline-flex items-center gap-0.5" title={`Ease of use: ${rating} of 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={14}
          className={n <= rating ? "fill-amber-400 text-amber-400" : "text-line-strong"}
        />
      ))}
      <span className="sr-only">{rating} of 5</span>
    </span>
  );
}

function Answer({ label, tone, children }: { label: string; tone?: "problem"; children: string }) {
  return (
    <div
      className={clsx(
        "rounded-lg px-3 py-2.5",
        tone === "problem" ? "border border-critical/15 bg-critical-soft" : "bg-surface-muted",
      )}
    >
      <div
        className={clsx(
          "text-[10px] font-semibold uppercase tracking-wider",
          tone === "problem" ? "text-critical" : "text-ink-subtle",
        )}
      >
        {label}
      </div>
      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-ink">{children}</p>
    </div>
  );
}

/**
 * Pre-purchase site feedback from the storefront carts, each entry paired with
 * the single-use reward code it earned.
 *
 * These are reviews of the STORE, not of products — the shopper hadn't
 * received anything when they wrote them. So the page leads with the things
 * that are only knowable from inside a live session: what broke, and what they
 * wanted and couldn't find.
 *
 * The page opens on what still needs reading. Three jobs get done here: fix
 * what shoppers said was broken, lift quotes they agreed to share, and judge
 * whether trading a reward code for feedback is paying for itself — `redeemed`
 * says which codes actually got spent.
 */
export default function FeedbackPage() {
  const [rows, setRows] = useState<Feedback[]>([]);
  const [redeemed, setRedeemed] = useState<Record<string, string>>({});
  const [notReady, setNotReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<TabKey | null>(null); // null until the first load picks one
  const [storeFilter, setStoreFilter] = useState<"all" | "sassy" | "ni">("all");
  const [sort, setSort] = useState<SortKey>("newest");
  const [page, setPage] = useState(0);

  const [deleteTarget, setDeleteTarget] = useState<Feedback | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/storefront-feedback", {
        headers: await authHeader(),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      const list = (json.feedback ?? []) as Feedback[];
      setRows(list);
      setRedeemed(json.redeemed ?? {});
      setNotReady(Boolean(json.notReady));
      setError(null);
      // Open on the unread pile when there is one; otherwise show everything.
      setTab((t) => t ?? (list.some((r) => r.status === "new") ? "new" : "all"));
    } catch {
      setError("Couldn't load feedback.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const activeTab: TabKey = tab ?? "all";

  /** Save a status or note change. Optimistic — this is a triage queue, and
   *  waiting a round-trip to see your own click land makes it feel broken. */
  async function patch(id: string, change: Partial<Pick<Feedback, "status" | "internal_note">>): Promise<boolean> {
    setSaving(id);
    const before = rows;
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...change } : r)));
    try {
      const res = await fetch(`/api/storefront-feedback/${id}`, {
        method: "PATCH",
        headers: { ...(await authHeader()), "Content-Type": "application/json" },
        body: JSON.stringify(change),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setError(json?.error ?? `Couldn't save (${res.status})`);
        setRows(before);
        return false;
      }
      setError(null);
      return true;
    } catch {
      setError("Couldn't save that change.");
      setRows(before);
      return false;
    } finally {
      setSaving(null);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    setDeleteError(null);
    try {
      const res = await fetch(`/api/storefront-feedback/${target.id}`, {
        method: "DELETE",
        headers: await authHeader(),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setDeleteError(json?.error ?? `Couldn't delete (${res.status})`);
        return;
      }
      setRows((rs) => rs.filter((r) => r.id !== target.id));
      setDeleteTarget(null);
    } catch {
      setDeleteError("Couldn't delete that entry.");
    } finally {
      setDeleting(false);
    }
  }

  function copyQuote(r: Feedback) {
    const text = quoteOf(r);
    if (!text) return;
    void navigator.clipboard.writeText(`“${text}” — ${r.name?.trim() || "A shopper"}`);
    setCopiedId(r.id);
    setTimeout(() => setCopiedId((id) => (id === r.id ? null : id)), 1500);
  }

  // The store picker scopes the whole page — tiles, word tally, counts, list.
  const inStore = useMemo(
    () => (storeFilter === "all" ? rows : rows.filter((r) => r.store === storeFilter)),
    [rows, storeFilter],
  );

  const counts = useMemo(() => {
    const c: Record<TabKey, number> = {
      all: inStore.length,
      bugs: inStore.filter((r) => r.had_issues).length,
      quotes: inStore.filter((r) => r.consent_publish && quoteOf(r)).length,
      new: 0,
      reviewed: 0,
      actioned: 0,
      archived: 0,
    };
    for (const r of inStore) c[r.status] += 1;
    return c;
  }, [inStore]);

  const stats = useMemo(() => {
    const withCode = inStore.filter((r) => r.code);
    const spent = withCode.filter((r) => redeemed[r.code!] !== undefined);
    const rated = inStore.filter((r) => r.ux_rating);
    const avg = rated.length ? rated.reduce((s, r) => s + (r.ux_rating ?? 0), 0) / rated.length : null;
    return {
      avg,
      rated: rated.length,
      openBugs: inStore.filter((r) => r.had_issues && r.status !== "actioned" && r.status !== "archived").length,
      converted: spent.length,
      conversion: withCode.length ? Math.round((spent.length / withCode.length) * 100) : null,
    };
  }, [inStore, redeemed]);

  /** How often each adjective was picked — the fastest read on the brand. */
  const tagTally = useMemo(() => {
    const t = new Map<string, number>();
    for (const r of inStore) {
      for (const tag of r.personality_tags ?? []) t.set(tag, (t.get(tag) ?? 0) + 1);
    }
    return PERSONALITY_TAGS.map((tag) => ({ tag, n: t.get(tag) ?? 0 }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
  }, [inStore]);
  const tagMax = Math.max(1, ...tagTally.map((x) => x.n));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = inStore.filter((r) => {
      if (activeTab === "bugs") {
        if (!r.had_issues) return false;
      } else if (activeTab === "quotes") {
        if (!r.consent_publish || !quoteOf(r)) return false;
      } else if (activeTab !== "all" && r.status !== activeTab) {
        return false;
      }
      if (!q) return true;
      return [
        r.personality,
        r.issues,
        r.recommendations,
        r.name,
        r.email,
        r.code,
        r.internal_note,
        ...(r.personality_tags ?? []),
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
    const time = (r: Feedback) => new Date(r.created_at).getTime();
    return [...list].sort((a, b) => {
      if (sort === "oldest") return time(a) - time(b);
      // Unrated entries sink to the bottom of either rating sort.
      if (sort === "lowest") return (a.ux_rating ?? 99) - (b.ux_rating ?? 99) || time(b) - time(a);
      if (sort === "highest") return (b.ux_rating ?? -1) - (a.ux_rating ?? -1) || time(b) - time(a);
      return time(b) - time(a);
    });
  }, [inStore, query, activeTab, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const selectCls =
    "rounded-lg border border-line bg-surface px-2.5 py-2 text-xs text-ink-secondary focus:border-brand-400 focus:outline-none";

  return (
    <div className="w-full space-y-5 p-6 md:px-8">
      <PageMeta
        title="Feedback & Testimonials"
        description="What shoppers said about the store while they were in the cart — problems to fix, and quotes you may use."
      />

      {error ? (
        <div className="flex items-start gap-2 rounded-xl border border-critical/20 bg-critical-soft px-4 py-3 text-sm text-critical">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100">
            <X size={14} />
          </button>
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-ink-muted">
          <Loader2 size={15} className="animate-spin" /> Loading feedback…
        </div>
      ) : notReady ? (
        <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <MessageSquare size={24} className="mx-auto text-ink-subtle" />
          <h2 className="mt-3 text-sm font-medium text-ink">Feedback table isn&apos;t set up yet</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-ink-muted">
            Run{" "}
            <code className="rounded bg-surface-sunken px-1 py-0.5 text-[11px]">
              supabase/migrations/20260723060000_storefront_feedback.sql
            </code>
            . Once it exists, feedback appears here the moment shoppers start leaving it.
          </p>
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line px-6 py-12 text-center">
          <MessageSquare size={24} className="mx-auto text-ink-subtle" />
          <p className="mt-2 text-sm font-medium text-ink">No feedback yet</p>
          <p className="mx-auto mt-1 max-w-md text-xs text-ink-muted">
            Shoppers are offered a reward code in the cart for answering a few questions. The offer stays hidden until
            the reward batch exists on{" "}
            <Link href="/storefronts/discounts" className="font-medium text-brand-700 hover:underline">
              Discounts
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          {/* Roll-up — each tile that has a list behind it opens that list. */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="To read"
              value={String(counts.new)}
              hint={counts.new === 0 ? "all caught up" : `of ${counts.all} responses`}
              onClick={() => {
                setTab("new");
                setPage(0);
              }}
            />
            <Stat
              label="Problems to fix"
              value={String(stats.openBugs)}
              hint={stats.openBugs === 0 ? "nothing open" : "said something broke"}
              alert={stats.openBugs > 0}
              onClick={() => {
                setTab("bugs");
                setPage(0);
              }}
            />
            <Stat
              label="Ease of use"
              value={stats.avg ? `${stats.avg.toFixed(1)} / 5` : "—"}
              hint={stats.rated ? `from ${stats.rated} rating${stats.rated === 1 ? "" : "s"}` : "no ratings yet"}
            />
            <Stat
              label="Rewards used"
              value={stats.conversion === null ? "—" : `${stats.converted} · ${stats.conversion}%`}
              hint="left feedback, then ordered"
            />
          </div>

          {/* How the site reads */}
          {tagTally.length > 0 ? (
            <div className="rounded-xl border border-line bg-surface p-4 shadow-card">
              <div className="text-sm font-medium text-ink">How shoppers describe the store</div>
              <p className="text-xs text-ink-muted">How many picked each word. Red ones are complaints.</p>
              <div className="mt-3 grid gap-x-8 gap-y-1.5 md:grid-cols-2">
                {tagTally.map(({ tag, n }) => {
                  const bad = NEGATIVE_TAGS.has(tag);
                  return (
                    <div key={tag} className="flex items-center gap-3">
                      <span className={clsx("w-28 shrink-0 truncate text-xs", bad ? "text-critical" : "text-ink-secondary")}>
                        {tag}
                      </span>
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken">
                        <div
                          className={clsx("h-full rounded-full", bad ? "bg-critical/60" : "bg-brand-700/70")}
                          style={{ width: `${(n / tagMax) * 100}%` }}
                        />
                      </div>
                      <span className="w-6 shrink-0 text-right text-xs tabular-nums text-ink-muted">{n}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Filters */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1 md:max-w-sm">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
                <input
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(0);
                  }}
                  placeholder="Search answers, name, email, code"
                  aria-label="Search feedback"
                  className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-8 text-sm text-ink placeholder:text-ink-subtle focus:border-brand-400 focus:outline-none"
                />
                {query ? (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink"
                  >
                    <X size={13} />
                  </button>
                ) : null}
              </div>
              <div className="ml-auto flex items-center gap-2">
                <select
                  value={storeFilter}
                  onChange={(e) => {
                    setStoreFilter(e.target.value as typeof storeFilter);
                    setPage(0);
                  }}
                  aria-label="Store"
                  className={selectCls}
                >
                  <option value="all">Both stores</option>
                  <option value="sassy">Sassy</option>
                  <option value="ni">NI</option>
                </select>
                <select
                  value={sort}
                  onChange={(e) => {
                    setSort(e.target.value as SortKey);
                    setPage(0);
                  }}
                  aria-label="Sort"
                  className={selectCls}
                >
                  <option value="newest">Newest first</option>
                  <option value="oldest">Oldest first</option>
                  <option value="lowest">Lowest rating first</option>
                  <option value="highest">Highest rating first</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Filter feedback">
              {TABS.map((t) => {
                const on = activeTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => {
                      setTab(t.key);
                      setPage(0);
                    }}
                    className={clsx(
                      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition",
                      on
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-line bg-surface text-ink-secondary hover:border-line-strong",
                      !on && counts[t.key] === 0 && "text-ink-subtle",
                    )}
                  >
                    {t.label}
                    <span className={clsx("tabular-nums", on ? "text-white/80" : "text-ink-subtle")}>{counts[t.key]}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Entries */}
          {pageItems.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line px-6 py-10 text-center">
              <p className="text-sm font-medium text-ink">
                {query
                  ? "Nothing matches that search"
                  : activeTab === "new"
                    ? "You're all caught up"
                    : activeTab === "quotes"
                      ? "No testimonials yet"
                      : "Nothing here"}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {query
                  ? "Try fewer words, or look in All."
                  : activeTab === "new"
                    ? "Every response has been read."
                    : activeTab === "quotes"
                      ? "A testimonial is feedback the shopper agreed to let you share."
                      : "No feedback in this list for this store."}
              </p>
              {query || activeTab !== "all" ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setTab("all");
                    setPage(0);
                  }}
                  className="mt-2 text-xs font-medium text-brand-700 hover:underline"
                >
                  Show all feedback
                </button>
              ) : null}
            </div>
          ) : (
            <ul className="space-y-3">
              {pageItems.map((r) => (
                <FeedbackCard
                  key={r.id}
                  entry={r}
                  spentOn={r.code ? redeemed[r.code] : undefined}
                  busy={saving === r.id}
                  copied={copiedId === r.id}
                  onStatus={(s) => void patch(r.id, { status: s })}
                  onSaveNote={(note) => patch(r.id, { internal_note: note })}
                  onCopy={() => copyQuote(r)}
                  onDelete={() => {
                    setDeleteError(null);
                    setDeleteTarget(r);
                  }}
                />
              ))}
            </ul>
          )}

          {filtered.length > PAGE_SIZE ? (
            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span>
                Showing {safePage * PAGE_SIZE + 1}–{Math.min((safePage + 1) * PAGE_SIZE, filtered.length)} of{" "}
                {filtered.length}
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={safePage === 0}
                  onClick={() => setPage(safePage - 1)}
                  className="rounded-lg border border-line px-2.5 py-1.5 font-medium text-ink-secondary hover:bg-surface-muted disabled:opacity-40"
                >
                  Previous
                </button>
                <span className="tabular-nums">
                  Page {safePage + 1} of {pageCount}
                </span>
                <button
                  type="button"
                  disabled={safePage >= pageCount - 1}
                  onClick={() => setPage(safePage + 1)}
                  className="rounded-lg border border-line px-2.5 py-1.5 font-medium text-ink-secondary hover:bg-surface-muted disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}

          <p className="text-[11px] text-ink-subtle">
            Only entries marked <span className="font-medium text-ink-muted">OK to share</span> may be quoted publicly.
            Nothing on this page emails the shopper.
            {rows.length >= 200 ? " Showing the latest 200 responses." : ""}
          </p>
        </>
      )}

      {deleteTarget ? (
        <DeleteFeedbackModal
          entry={deleteTarget}
          redeemed={deleteTarget.code ? redeemed[deleteTarget.code] !== undefined : false}
          deleting={deleting}
          error={deleteError}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={confirmDelete}
        />
      ) : null}
    </div>
  );
}

function FeedbackCard({
  entry: r,
  spentOn,
  busy,
  copied,
  onStatus,
  onSaveNote,
  onCopy,
  onDelete,
}: {
  entry: Feedback;
  /** Order id the reward code was spent on ("" if unknown); undefined = unspent. */
  spentOn: string | undefined;
  busy: boolean;
  copied: boolean;
  onStatus: (s: Status) => void;
  onSaveNote: (note: string | null) => Promise<boolean>;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [draft, setDraft] = useState(r.internal_note ?? "");
  const quote = quoteOf(r);
  const who = r.name?.trim() || "Anonymous shopper";

  async function saveNote() {
    const ok = await onSaveNote(draft.trim() || null);
    if (ok) setNoteOpen(false);
  }

  return (
    <li className="rounded-xl border border-line bg-surface p-4 shadow-card">
      {/* Who, where, when — then what state it's in. */}
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-semibold text-ink">{who}</span>
            {r.email ? (
              <a href={`mailto:${r.email}`} className="text-xs text-ink-muted underline-offset-2 hover:text-ink hover:underline">
                {r.email}
              </a>
            ) : null}
          </div>
          <div className="mt-0.5 text-[11px] text-ink-subtle">
            {STORE_LABEL[r.store]} ·{" "}
            <time dateTime={r.created_at} title={new Date(r.created_at).toLocaleString()}>
              {ago(r.created_at)}
            </time>
          </div>
        </div>
        <span className={clsx("rounded-full border px-2 py-0.5 text-[11px] font-medium", STATUS_CHIP[r.status])}>
          {STATUS_LABEL[r.status]}
        </span>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Stars rating={r.ux_rating} />
        {r.had_issues ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-critical/20 bg-critical-soft px-2 py-0.5 text-[11px] font-medium text-critical">
            <Bug size={11} /> Reported a problem
          </span>
        ) : null}
        {r.consent_publish ? (
          <span className="inline-flex items-center gap-1 rounded-full border border-positive/20 bg-positive-soft px-2 py-0.5 text-[11px] font-medium text-positive">
            <Check size={11} /> OK to share
          </span>
        ) : (
          <span
            className="rounded-full border border-line bg-surface-sunken px-2 py-0.5 text-[11px] font-medium text-ink-muted"
            title="The shopper didn't agree to be quoted"
          >
            Internal only
          </span>
        )}
        {(r.personality_tags ?? []).map((t) => (
          <span
            key={t}
            className={clsx(
              "rounded-full px-2 py-0.5 text-[11px]",
              NEGATIVE_TAGS.has(t) ? "bg-critical-soft text-critical" : "bg-surface-sunken text-ink-secondary",
            )}
          >
            {t}
          </span>
        ))}
      </div>

      {r.issues || r.recommendations || r.personality ? (
        <div className="mt-3 space-y-2">
          {r.issues ? (
            <Answer label="What went wrong" tone="problem">
              {r.issues}
            </Answer>
          ) : null}
          {r.recommendations ? <Answer label="What they'd change">{r.recommendations}</Answer> : null}
          {r.personality ? <Answer label="How the store feels">{r.personality}</Answer> : null}
        </div>
      ) : null}

      {/* Reward */}
      {r.code ? (
        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-ink-muted">
          <span>Reward code</span>
          <span className="font-mono text-ink-secondary">{r.code}</span>
          {spentOn !== undefined ? (
            spentOn ? (
              <Link
                href={`/storefronts/purchases/${spentOn}`}
                className="inline-flex items-center gap-1 rounded-full border border-positive/20 bg-positive-soft px-2 py-0.5 font-medium text-positive hover:underline"
              >
                <Check size={11} /> Used — open the order <ArrowUpRight size={11} />
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full border border-positive/20 bg-positive-soft px-2 py-0.5 font-medium text-positive">
                <Check size={11} /> Used
              </span>
            )
          ) : (
            <span className="text-ink-subtle">· not used yet</span>
          )}
        </div>
      ) : null}

      {/* Team note — never shown to the shopper. */}
      {noteOpen ? (
        <div className="mt-3">
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="A note for the team — e.g. fixed in the cart on Nov 30"
            className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-brand-400 focus:outline-none"
          />
          <div className="mt-1.5 flex items-center gap-2">
            <button
              type="button"
              onClick={saveNote}
              disabled={busy}
              className="rounded-lg bg-brand-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-brand-700 disabled:opacity-50"
            >
              Save note
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(r.internal_note ?? "");
                setNoteOpen(false);
              }}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-surface-muted"
            >
              Cancel
            </button>
            <span className="text-[11px] text-ink-subtle">Only the team sees this.</span>
          </div>
        </div>
      ) : r.internal_note ? (
        <button
          type="button"
          onClick={() => setNoteOpen(true)}
          title="Edit note"
          className="mt-3 flex w-full items-start gap-2 rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-left text-xs text-ink hover:border-warning/40"
        >
          <StickyNote size={13} className="mt-0.5 shrink-0 text-warning" />
          <span className="whitespace-pre-wrap">{r.internal_note}</span>
        </button>
      ) : null}

      {/* Actions — the next step first, housekeeping to the right. */}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
        {r.status === "new" ? (
          <CardButton primary disabled={busy} onClick={() => onStatus("reviewed")}>
            <Check size={12} /> Mark as read
          </CardButton>
        ) : null}
        {r.status === "new" || r.status === "reviewed" ? (
          <CardButton disabled={busy} onClick={() => onStatus("actioned")}>
            <Check size={12} /> Mark done
          </CardButton>
        ) : null}
        {r.status === "actioned" || r.status === "archived" ? (
          <CardButton disabled={busy} onClick={() => onStatus("new")}>
            <RotateCcw size={12} /> Move back to To read
          </CardButton>
        ) : null}
        {r.consent_publish && quote ? (
          <CardButton onClick={onCopy}>
            {copied ? <Check size={12} /> : <Quote size={12} />}
            {copied ? "Copied" : "Copy quote"}
          </CardButton>
        ) : null}
        {!noteOpen && !r.internal_note ? (
          <CardButton onClick={() => setNoteOpen(true)}>
            <StickyNote size={12} /> Add note
          </CardButton>
        ) : null}

        <div className="ml-auto flex items-center gap-1">
          {r.status !== "archived" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onStatus("archived")}
              title="Archive — hide from the working lists, keep the record"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
            >
              <Archive size={12} /> Archive
            </button>
          ) : null}
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete feedback from ${who}`}
            title="Delete"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-critical-soft hover:text-critical"
          >
            <Trash2 size={12} /> Delete
          </button>
        </div>
      </div>
    </li>
  );
}

function CardButton({
  primary,
  disabled,
  onClick,
  children,
}: {
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-40",
        primary
          ? "bg-brand-900 text-white hover:bg-brand-700"
          : "border border-line text-ink-secondary hover:border-line-strong hover:text-ink",
      )}
    >
      {children}
    </button>
  );
}

function DeleteFeedbackModal({
  entry,
  redeemed,
  deleting,
  error,
  onCancel,
  onConfirm,
}: {
  entry: Feedback;
  /** The reward code this entry earned has already been spent. */
  redeemed: boolean;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !deleting) onCancel();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [deleting, onCancel]);

  const who = entry.name?.trim() || entry.email || "an anonymous shopper";
  const excerpt = (quoteOf(entry) ?? entry.issues ?? "").trim();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={() => {
        if (!deleting) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-feedback-title"
      >
        <div className="flex items-start gap-3 p-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-critical-soft text-critical">
            <Trash2 size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="delete-feedback-title" className="text-sm font-semibold text-ink">
              Delete this {entry.consent_publish ? "testimonial" : "feedback"}?
            </h3>
            <p className="mt-1 text-xs text-ink-muted">
              From {who} · {STORE_LABEL[entry.store]} · {ago(entry.created_at)}
            </p>
            {excerpt ? (
              <p className="mt-2 line-clamp-3 rounded-lg bg-surface-muted px-3 py-2 text-sm text-ink-secondary">
                “{excerpt}”
              </p>
            ) : null}
            <p className="mt-3 text-sm text-ink-secondary">
              It&apos;s removed for good and can&apos;t be brought back. To just get it out of the way, use{" "}
              <span className="font-medium text-ink">Archive</span> instead.
            </p>
            {entry.code ? (
              <div className="mt-2 rounded-lg border border-warning/20 bg-warning-soft px-3 py-2 text-xs text-ink-secondary">
                {redeemed
                  ? `The reward code ${entry.code} was already used; that order isn't affected.`
                  : `The reward code ${entry.code} keeps working.`}{" "}
                {entry.email ? "This shopper will be able to leave feedback, and earn a code, again." : ""}
              </div>
            ) : null}
            {error ? (
              <div className="mt-2 rounded-lg border border-critical/20 bg-critical-soft px-3 py-2 text-xs text-critical">
                {error}
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-line px-5 py-3">
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            disabled={deleting}
            className="rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition hover:bg-surface-muted disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            Delete
          </button>
        </div>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  alert = false,
  onClick,
}: {
  label: string;
  value: string;
  hint?: string;
  alert?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="text-xs text-ink-muted">{label}</div>
      <div className={clsx("mt-1 text-2xl font-semibold tabular-nums", alert ? "text-critical" : "text-ink")}>{value}</div>
      {hint ? <div className="text-[11px] text-ink-subtle">{hint}</div> : null}
    </>
  );
  const cls = clsx(
    "rounded-xl border bg-surface px-4 py-3.5 text-left shadow-card",
    alert ? "border-critical/30" : "border-line",
  );
  return onClick ? (
    <button type="button" onClick={onClick} className={clsx(cls, "transition hover:border-line-strong")}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
