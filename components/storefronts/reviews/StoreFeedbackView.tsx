"use client";

import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import { Fragment, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArrowUpRight,
  BarChart3,
  Bug,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  MessageSquare,
  Quote,
  RotateCcw,
  Search,
  StickyNote,
  Trash2,
} from "lucide-react";
import clsx from "clsx";
import { NEGATIVE_TAGS, PERSONALITY_TAGS } from "@/lib/storefrontFeedback";
import {
  Pager,
  GlassSearch,
  SkeletonRows,
  Stars,
  StoreBadge,
  STORE_LABEL,
  GlassTableHead,
  TableMessage,
  ago,
  authHeader,
  type StoreKey,
} from "./shared";
import { FilterSelect } from "@/components/listPage";

export type FeedbackStatus = "new" | "reviewed" | "actioned" | "archived";

export type Feedback = {
  id: string;
  store: StoreKey;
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
  status: FeedbackStatus;
  internal_note: string | null;
  created_at: string;
};

const PAGE_SIZE = 25;

type ListKey = "all" | FeedbackStatus | "bugs" | "quotes";
/** The lists that can be ticked; several ticked shows feedback in any of them. */
type PickKey = Exclude<ListKey, "all">;
const LISTS: { key: PickKey; label: string }[] = [
  { key: "new", label: "To read" },
  { key: "bugs", label: "Reported a problem" },
  { key: "quotes", label: "Testimonials" },
  { key: "reviewed", label: "Read" },
  { key: "actioned", label: "Done" },
  { key: "archived", label: "Archived" },
];
const STORE_OPTIONS = [
  { value: "sassy", label: "Sassy" },
  { value: "ni", label: "NI" },
];

/* The stored statuses keep their names; these are the words people see. */
const STATUS_LABEL: Record<FeedbackStatus, string> = {
  new: "To read",
  reviewed: "Read",
  actioned: "Done",
  archived: "Archived",
};

const STATUS_CHIP: Record<FeedbackStatus, string> = {
  new: "bg-amber-50 text-amber-700",
  reviewed: "bg-gray-100 text-gray-600",
  actioned: "bg-emerald-50 text-emerald-700",
  archived: "bg-gray-100 text-gray-400",
};

type SortKey = "newest" | "oldest" | "lowest" | "highest";

const COLS = [
  { label: "", className: "w-6 pr-0" },
  { label: "What they said" },
  { label: "Ease of use" },
  { label: "Shopper" },
  { label: "Store" },
  { label: "Reward" },
  { label: "Received" },
  { label: "Status", className: "text-right" },
];

/** The line worth quoting: what they said about the store, else what they'd change. */
function quoteOf(r: Feedback): string | null {
  return r.personality?.trim() || r.recommendations?.trim() || null;
}

/** The headline for a row: a problem beats a compliment. */
function headlineOf(r: Feedback): string {
  return r.issues?.trim() || quoteOf(r) || (r.personality_tags ?? []).join(", ") || "Rated only";
}

/**
 * What shoppers said about the store itself while in the cart — answered in
 * exchange for a reward code. Problems to fix, plus testimonials (entries
 * where the shopper agreed to be quoted).
 */
export default function StoreFeedbackView({
  rows,
  setRows,
  redeemed,
  loading,
  notReady,
  onError,
  lead,
}: {
  rows: Feedback[];
  setRows: React.Dispatch<React.SetStateAction<Feedback[]>>;
  /** Reward code → order id it was spent on ("" if unknown). */
  redeemed: Record<string, string>;
  loading: boolean;
  notReady: boolean;
  onError: (msg: string | null) => void;
  lead: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  // Ticked lists and stores; none ticked means all.
  const [listSel, setListSel] = useState<PickKey[] | null>(null);
  const [storeSel, setStoreSel] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("newest");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [wordsOpen, setWordsOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Feedback | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const inStore = useMemo(
    () => (storeSel.length ? rows.filter((r) => storeSel.includes(r.store)) : rows),
    [rows, storeSel],
  );

  const counts = useMemo(() => {
    const c: Record<ListKey, number> = {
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

  const lists: PickKey[] = useMemo(() => listSel ?? (counts.new > 0 ? ["new"] : []), [listSel, counts.new]);
  /** The one list being looked at, when it is just one. */
  const list: ListKey | null = lists.length === 1 ? lists[0] : lists.length === 0 ? "all" : null;

  const summary = useMemo(() => {
    const rated = inStore.filter((r) => r.ux_rating);
    const withCode = inStore.filter((r) => r.code);
    const spent = withCode.filter((r) => redeemed[r.code!] !== undefined).length;
    const openBugs = inStore.filter((r) => r.had_issues && r.status !== "actioned" && r.status !== "archived").length;
    const bits: string[] = [];
    if (rated.length) {
      const avg = rated.reduce((s, r) => s + (r.ux_rating ?? 0), 0) / rated.length;
      bits.push(`${avg.toFixed(1)}★ ease of use`);
    }
    if (withCode.length) bits.push(`${spent} of ${withCode.length} rewards used`);
    bits.push(openBugs ? `${openBugs} open problem${openBugs === 1 ? "" : "s"}` : "no open problems");
    return bits.join(" · ");
  }, [inStore, redeemed]);

  /** How often each adjective was picked — the fastest read on the brand. */
  const tagTally = useMemo(() => {
    const t = new Map<string, number>();
    for (const r of inStore) for (const tag of r.personality_tags ?? []) t.set(tag, (t.get(tag) ?? 0) + 1);
    return PERSONALITY_TAGS.map((tag) => ({ tag, n: t.get(tag) ?? 0 }))
      .filter((x) => x.n > 0)
      .sort((a, b) => b.n - a.n);
  }, [inStore]);
  const tagMax = Math.max(1, ...tagTally.map((x) => x.n));

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const out = inStore.filter((r) => {
      if (
        lists.length &&
        !lists.some((k) => (k === "bugs" ? !!r.had_issues : k === "quotes" ? r.consent_publish && !!quoteOf(r) : r.status === k))
      )
        return false;
      if (!q) return true;
      return [r.personality, r.issues, r.recommendations, r.name, r.email, r.code, r.internal_note, ...(r.personality_tags ?? [])]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
    const t = (r: Feedback) => new Date(r.created_at).getTime();
    return [...out].sort((a, b) => {
      if (sort === "oldest") return t(a) - t(b);
      // Unrated entries sink to the bottom of either rating sort.
      if (sort === "lowest") return (a.ux_rating ?? 99) - (b.ux_rating ?? 99) || t(b) - t(a);
      if (sort === "highest") return (b.ux_rating ?? -1) - (a.ux_rating ?? -1) || t(b) - t(a);
      return t(b) - t(a);
    });
  }, [inStore, query, lists, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  /** Save a status or note change. Optimistic — this is a triage queue. */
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
        onError(json?.error ?? `Couldn't save that change (${res.status}). Try again.`);
        setRows(before);
        return false;
      }
      onError(null);
      return true;
    } catch {
      onError("Couldn't save that change — check your connection and try again.");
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
        setDeleteError(json?.error ?? `Couldn't delete (${res.status}). Try again.`);
        return;
      }
      setRows((rs) => rs.filter((r) => r.id !== target.id));
      setDeleteTarget(null);
    } catch {
      setDeleteError("Couldn't delete that entry — check your connection and try again.");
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

  const resetPage = () => setPage(0);

  return (
    <>
      <div className="flex flex-wrap items-center gap-2.5">
        {lead}
        <GlassSearch
          value={query}
          onChange={(v) => {
            setQuery(v);
            resetPage();
          }}
          placeholder="Search answers, name, email, code…"
        />
        <MultiSelectFilter
          selected={lists}
          onChange={(v) => {
            setListSel(LISTS.map((l) => l.key).filter((k) => v.includes(k)));
            resetPage();
          }}
          options={LISTS.map((l) => ({ value: l.key, label: `${l.label} (${counts[l.key]})` }))}
          placeholder={`All feedback (${counts.all})`}
          searchPlaceholder="Type a list…"
          noun="lists"
          title="Which feedback to show"
        />
        <MultiSelectFilter
          selected={storeSel}
          onChange={(v) => {
            setStoreSel(v);
            resetPage();
          }}
          options={STORE_OPTIONS}
          placeholder="Both stores"
          searchPlaceholder="Type a store…"
          noun="stores"
        />
        <FilterSelect value={sort} onChange={(e) => setSort(e.target.value as SortKey)} className="glass-input shrink-0 cursor-pointer px-3 text-sm font-medium text-ink-secondary" aria-label="Sort">
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="lowest">Lowest rating</option>
          <option value="highest">Highest rating</option>
        </FilterSelect>
        <div className="ml-auto shrink-0">
          <button
            type="button"
            onClick={() => setWordsOpen((o) => !o)}
            aria-expanded={wordsOpen}
            disabled={tagTally.length === 0}
            title={tagTally.length ? "How shoppers describe the store" : "No words picked yet"}
            aria-pressed={wordsOpen}
            className="glass-btn"
          >
            <BarChart3 size={14} />
            Shopper words
          </button>
        </div>
      </div>

      {wordsOpen && tagTally.length > 0 ? (
        <div className="glass-card p-4">
          <div className="flex items-baseline gap-2">
            <div className="text-sm font-medium text-ink">How shoppers describe the store</div>
            <div className="text-xs text-ink-subtle">times each word was picked · red ones are complaints</div>
          </div>
          <div className="mt-3 grid gap-x-8 gap-y-1.5 md:grid-cols-2">
            {tagTally.map(({ tag, n }) => {
              const bad = NEGATIVE_TAGS.has(tag);
              return (
                <div key={tag} className="flex items-center gap-3">
                  <span className={clsx("w-28 shrink-0 truncate text-xs", bad ? "text-red-600" : "text-gray-600")}>{tag}</span>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-brand-900/8">
                    <div
                      className={clsx("h-full rounded-full", bad ? "bg-red-400" : "bg-brand-700")}
                      style={{ width: `${(n / tagMax) * 100}%` }}
                    />
                  </div>
                  <span className="w-6 shrink-0 text-right text-xs tabular-nums text-gray-400">{n}</span>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-xs">
          <GlassTableHead cols={COLS} />
          {loading ? (
            <SkeletonRows cols={COLS.length} />
          ) : notReady ? (
            <TableMessage cols={COLS.length} icon={<MessageSquare size={18} />} title="The feedback table isn't set up yet">
              Run the <span className="font-mono text-xs">storefront_feedback</span> migration (supabase db push).
            </TableMessage>
          ) : rows.length === 0 ? (
            <TableMessage cols={COLS.length} icon={<MessageSquare size={18} />} title="No feedback yet">
              Shoppers are offered a reward code in the cart for answering a few questions. The offer stays hidden until the
              reward batch exists on{" "}
              <Link href="/storefronts/discounts" className="font-medium text-gray-900 hover:underline">
                Discounts
              </Link>
              .
            </TableMessage>
          ) : pageItems.length === 0 ? (
            <TableMessage
              cols={COLS.length}
              icon={list === "new" && !query ? <Check size={18} /> : <Search size={18} />}
              title={
                query
                  ? "Nothing matches that search"
                  : list === "new"
                    ? "All caught up"
                    : list === "quotes"
                      ? "No testimonials yet"
                      : "Nothing in this list"
              }
            >
              {list === "quotes" && !query ? (
                <p>A testimonial is feedback the shopper agreed to let you share.</p>
              ) : null}
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setListSel([]);
                  setStoreSel([]);
                  resetPage();
                }}
                className="mt-1 text-sm font-medium text-ink underline-offset-2 hover:underline"
              >
                Show all feedback
              </button>
            </TableMessage>
          ) : (
            <tbody className="glass-rows">
              {pageItems.map((r) => {
                const open = openId === r.id;
                const busy = saving === r.id;
                const spentOn = r.code ? redeemed[r.code] : undefined;
                return (
                  <Fragment key={r.id}>
                    <tr
                      onClick={() => setOpenId(open ? null : r.id)}
                      className={clsx(
                        "cursor-pointer align-top transition-colors hover:bg-white/70",
                        open && "bg-brand-50/60",
                      )}
                    >
                      <td className="py-2.5 pl-3 pr-0 text-gray-300">
                        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                      </td>
                      <td className="max-w-[380px] px-3 py-2.5">
                        <div className="flex items-center gap-1.5">
                          {r.had_issues ? (
                            <Bug size={12} className="shrink-0 text-red-500" aria-label="Reported a problem" />
                          ) : null}
                          {r.consent_publish && quoteOf(r) ? (
                            <Quote size={12} className="shrink-0 text-emerald-600" aria-label="OK to share" />
                          ) : null}
                          <span className={clsx("truncate", r.had_issues ? "text-red-700" : "text-gray-900")}>
                            {headlineOf(r)}
                          </span>
                          {r.internal_note ? (
                            <StickyNote size={12} className="shrink-0 text-amber-500" aria-label="Has a team note" />
                          ) : null}
                        </div>
                        {(r.personality_tags ?? []).length ? (
                          <div className="mt-0.5 truncate text-gray-400">{(r.personality_tags ?? []).join(" · ")}</div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <Stars rating={r.ux_rating} label="Ease of use" />
                      </td>
                      <td className="max-w-[180px] px-3 py-2.5">
                        <div className="truncate text-gray-700">{r.name?.trim() || "Anonymous"}</div>
                        {r.email ? <div className="truncate text-[11px] text-gray-400">{r.email}</div> : null}
                      </td>
                      <td className="px-3 py-2.5">
                        <StoreBadge store={r.store} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {!r.code ? (
                          <span className="text-gray-300">—</span>
                        ) : spentOn !== undefined ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            <Check size={11} /> Used
                          </span>
                        ) : (
                          <span className="text-gray-400">Not used</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-gray-500" title={new Date(r.created_at).toLocaleString()}>
                        {ago(r.created_at)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end">
                          {r.status === "new" ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void patch(r.id, { status: "reviewed" })}
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-gray-200 px-2 text-[11px] font-medium text-gray-600 transition hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40"
                            >
                              {busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}
                              Mark read
                            </button>
                          ) : (
                            <span className={clsx("rounded-md px-2 py-0.5 text-[11px] font-medium", STATUS_CHIP[r.status])}>
                              {STATUS_LABEL[r.status]}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                    {open ? (
                      <tr className="bg-brand-50/40">
                        <td />
                        <td colSpan={COLS.length - 1} className="px-3 pb-4 pt-1">
                          <FeedbackDetail
                            entry={r}
                            spentOn={spentOn}
                            busy={busy}
                            copied={copiedId === r.id}
                            onStatus={(s) => void patch(r.id, { status: s })}
                            onSaveNote={(note) => patch(r.id, { internal_note: note })}
                            onCopy={() => copyQuote(r)}
                            onDelete={() => {
                              setDeleteError(null);
                              setDeleteTarget(r);
                            }}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          )}
        </table>
      </div>

      {!loading ? (
        <Pager
          page={safePage}
          pageCount={pageCount}
          total={filtered.length}
          pageSize={PAGE_SIZE}
          onPage={setPage}
          summary={inStore.length ? summary : null}
        />
      ) : null}

      {!loading && rows.length > 0 ? (
        <p className="text-[11px] text-gray-400">
          Only entries marked <span className="font-medium text-gray-500">OK to share</span> may be quoted publicly. Nothing
          here emails the shopper.
          {rows.length >= 200 ? " Showing the latest 200 responses." : ""}
        </p>
      ) : null}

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
    </>
  );
}

function FeedbackDetail({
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
  spentOn: string | undefined;
  busy: boolean;
  copied: boolean;
  onStatus: (s: FeedbackStatus) => void;
  onSaveNote: (note: string | null) => Promise<boolean>;
  onCopy: () => void;
  onDelete: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [draft, setDraft] = useState(r.internal_note ?? "");
  const quote = quoteOf(r);

  async function saveNote() {
    const ok = await onSaveNote(draft.trim() || null);
    if (ok) setNoteOpen(false);
  }

  return (
    <div className="max-w-3xl space-y-3">
      {(r.personality_tags ?? []).length || r.consent_publish ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {r.consent_publish ? (
            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
              <Check size={11} /> OK to share
            </span>
          ) : (
            <span className="rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-500" title="The shopper didn't agree to be quoted">
              Internal only
            </span>
          )}
          {(r.personality_tags ?? []).map((t) => (
            <span
              key={t}
              className={clsx(
                "rounded-md px-2 py-0.5 text-[11px]",
                NEGATIVE_TAGS.has(t) ? "bg-red-50 text-red-700" : "bg-white text-gray-600 ring-1 ring-gray-200",
              )}
            >
              {t}
            </span>
          ))}
        </div>
      ) : null}

      {r.issues || r.recommendations || r.personality ? (
        <div className="grid gap-2 md:grid-cols-2">
          {r.issues ? (
            <Answer label="What went wrong" problem>
              {r.issues}
            </Answer>
          ) : null}
          {r.recommendations ? <Answer label="What they'd change">{r.recommendations}</Answer> : null}
          {r.personality ? <Answer label="How the store feels">{r.personality}</Answer> : null}
        </div>
      ) : (
        <p className="text-xs text-gray-400">They only left a rating.</p>
      )}

      {r.code ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-gray-500">
          <span>Reward code</span>
          <span className="font-mono text-gray-700">{r.code}</span>
          {spentOn !== undefined ? (
            spentOn ? (
              <Link
                href={`/storefronts/purchases/${spentOn}`}
                className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700 hover:underline"
              >
                Used — open the order <ArrowUpRight size={11} />
              </Link>
            ) : (
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">Used</span>
            )
          ) : (
            <span className="text-gray-400">· not used yet</span>
          )}
        </div>
      ) : null}

      {/* Team note — never shown to the shopper. */}
      {noteOpen ? (
        <div>
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            rows={2}
            maxLength={2000}
            placeholder="A note for the team — e.g. fixed in the cart on Nov 30"
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
          <div className="mt-1.5 flex items-center gap-2">
            <button
              type="button"
              onClick={saveNote}
              disabled={busy}
              className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50"
            >
              Save note
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(r.internal_note ?? "");
                setNoteOpen(false);
              }}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:bg-white"
            >
              Cancel
            </button>
            <span className="text-[11px] text-gray-400">Only the team sees this.</span>
          </div>
        </div>
      ) : r.internal_note ? (
        <button
          type="button"
          onClick={() => setNoteOpen(true)}
          title="Edit note"
          className="flex w-full items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-left text-xs text-gray-800 hover:border-amber-300"
        >
          <StickyNote size={13} className="mt-0.5 shrink-0 text-amber-600" />
          <span className="whitespace-pre-wrap">{r.internal_note}</span>
        </button>
      ) : null}

      <div className="flex flex-wrap items-center gap-1.5">
        {r.status === "new" || r.status === "reviewed" ? (
          <DetailButton primary disabled={busy} onClick={() => onStatus("actioned")}>
            <Check size={12} /> Mark done
          </DetailButton>
        ) : null}
        {r.status === "actioned" || r.status === "archived" ? (
          <DetailButton disabled={busy} onClick={() => onStatus("new")}>
            <RotateCcw size={12} /> Move back to To read
          </DetailButton>
        ) : null}
        {r.consent_publish && quote ? (
          <DetailButton onClick={onCopy}>
            {copied ? <Check size={12} /> : <Quote size={12} />}
            {copied ? "Copied" : "Copy quote"}
          </DetailButton>
        ) : null}
        {!noteOpen && !r.internal_note ? (
          <DetailButton onClick={() => setNoteOpen(true)}>
            <StickyNote size={12} /> Add note
          </DetailButton>
        ) : null}
        <div className="ml-auto flex items-center gap-1">
          {r.status !== "archived" ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => onStatus("archived")}
              title="Archive — hide from the working lists, keep the record"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:bg-white hover:text-gray-900 disabled:opacity-40"
            >
              <Archive size={12} /> Archive
            </button>
          ) : null}
          <button
            type="button"
            onClick={onDelete}
            title="Delete"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-gray-500 transition hover:bg-red-50 hover:text-red-700"
          >
            <Trash2 size={12} /> Delete
          </button>
        </div>
      </div>
    </div>
  );
}

function Answer({ label, problem, children }: { label: string; problem?: boolean; children: string }) {
  return (
    <div className={clsx("rounded-lg px-3 py-2.5", problem ? "border border-red-100 bg-red-50" : "border border-gray-200 bg-white")}>
      <div className={clsx("text-[10px] font-medium uppercase tracking-wider", problem ? "text-red-600" : "text-gray-400")}>
        {label}
      </div>
      <p className="mt-0.5 whitespace-pre-wrap text-sm text-gray-800">{children}</p>
    </div>
  );
}

function DetailButton({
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
        "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition disabled:opacity-40",
        primary ? "bg-gray-900 text-white hover:bg-gray-800" : "border border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:text-gray-900",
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
        className="w-full max-w-md rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="delete-feedback-title"
      >
        <div className="flex items-start gap-3 p-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
            <Trash2 size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 id="delete-feedback-title" className="text-sm font-semibold text-gray-900">
              Delete this {entry.consent_publish ? "testimonial" : "feedback"}?
            </h3>
            <p className="mt-1 text-xs text-gray-500">
              From {who} · {STORE_LABEL[entry.store]} · {ago(entry.created_at)}
            </p>
            {excerpt ? (
              <p className="mt-2 line-clamp-3 rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600">“{excerpt}”</p>
            ) : null}
            <p className="mt-3 text-sm text-gray-600">
              It&apos;s removed for good and can&apos;t be brought back. To just get it out of the way, use{" "}
              <span className="font-medium text-gray-900">Archive</span> instead.
            </p>
            {entry.code ? (
              <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-gray-700">
                {redeemed
                  ? `The reward code ${entry.code} was already used; that order isn't affected.`
                  : `The reward code ${entry.code} keeps working.`}{" "}
                {entry.email ? "This shopper will be able to leave feedback, and earn a code, again." : ""}
              </div>
            ) : null}
            {error ? (
              <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>
            ) : null}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-100 px-5 py-3">
          <button
            type="button"
            autoFocus
            onClick={onCancel}
            disabled={deleting}
            className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-50 disabled:opacity-40"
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
