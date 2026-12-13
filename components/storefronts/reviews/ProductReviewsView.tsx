"use client";

import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import { Fragment, useMemo, useState } from "react";
import { BadgeCheck, Check, ChevronDown, ChevronRight, Loader2, RotateCcw, Search, Star, X } from "lucide-react";
import clsx from "clsx";
import {
  Pager,
  ReviewLinksButton,
  GlassSearch,
  SkeletonRows,
  Stars,
  StoreBadge,
  GlassTableHead,
  TableMessage,
  ago,
  authHeader,
  type StoreKey,
} from "./shared";
import { FilterSelect } from "@/components/listPage";

export type ReviewStatus = "pending" | "approved" | "rejected";

export type ProductReview = {
  id: string;
  created_at: string;
  store: StoreKey;
  part: string | null;
  product_name: string | null;
  rating: number;
  title: string | null;
  body: string;
  display_name: string;
  email: string;
  verified: boolean;
  source: "insert" | "email" | "invoice" | null;
  consent_feature: boolean;
  status: ReviewStatus;
  reviewed_at: string | null;
};

const PAGE_SIZE = 25;

type StatusFilter = "all" | ReviewStatus;
const STATUS_KEYS: ReviewStatus[] = ["pending", "approved", "rejected"];
const STORE_OPTIONS = [
  { value: "sassy", label: "Sassy" },
  { value: "ni", label: "NI" },
];
type SortKey = "newest" | "oldest" | "lowest" | "highest";

const STATUS_LABEL: Record<ReviewStatus, string> = {
  pending: "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

const STATUS_CHIP: Record<ReviewStatus, string> = {
  pending: "bg-amber-50 text-amber-700",
  approved: "bg-emerald-50 text-emerald-700",
  rejected: "bg-gray-100 text-gray-500",
};

const SOURCE_LABEL: Record<NonNullable<ProductReview["source"]>, string> = {
  insert: "Order insert QR",
  email: "Email link",
  invoice: "Invoice link",
};

const COLS = [
  { label: "", className: "w-6 pr-0" },
  { label: "Review" },
  { label: "Rating" },
  { label: "Product" },
  { label: "Reviewer" },
  { label: "Store" },
  { label: "Received" },
  { label: "Status", className: "text-right" },
];

/**
 * Product reviews from D2C customers, left on each storefront's /review page
 * (order-insert QR, email link, invoice link). Everything arrives pending;
 * nothing shows publicly until approved here — and even then only reviews
 * whose author ticked "you may feature my review".
 */
export default function ProductReviewsView({
  rows,
  setRows,
  loading,
  notReady,
  onError,
  lead,
}: {
  rows: ProductReview[];
  setRows: React.Dispatch<React.SetStateAction<ProductReview[]>>;
  loading: boolean;
  notReady: boolean;
  onError: (msg: string | null) => void;
  /** The view switcher, rendered first in the toolbar. */
  lead: React.ReactNode;
}) {
  const [query, setQuery] = useState("");
  // null = not chosen yet: open on the pending pile when there is one.
  // Ticked statuses and stores; none ticked means all.
  const [statusSel, setStatusSel] = useState<ReviewStatus[] | null>(null);
  const [storeSel, setStoreSel] = useState<string[]>([]);
  const [sort, setSort] = useState<SortKey>("newest");
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);

  const inStore = useMemo(
    () => (storeSel.length ? rows.filter((r) => storeSel.includes(r.store)) : rows),
    [rows, storeSel],
  );

  const counts = useMemo(() => {
    const c: Record<StatusFilter, number> = { all: inStore.length, pending: 0, approved: 0, rejected: 0 };
    for (const r of inStore) c[r.status] += 1;
    return c;
  }, [inStore]);

  const statuses: ReviewStatus[] = useMemo(() => statusSel ?? (counts.pending > 0 ? ["pending"] : []), [statusSel, counts.pending]);
  /** Looking at the pending pile and nothing else. */
  const pendingOnly = statuses.length === 1 && statuses[0] === "pending";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = inStore.filter((r) => {
      if (statuses.length && !statuses.includes(r.status)) return false;
      if (!q) return true;
      return [r.title, r.body, r.display_name, r.email, r.product_name, r.part]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
    const t = (r: ProductReview) => new Date(r.created_at).getTime();
    return [...list].sort((a, b) => {
      if (sort === "oldest") return t(a) - t(b);
      if (sort === "lowest") return a.rating - b.rating || t(b) - t(a);
      if (sort === "highest") return b.rating - a.rating || t(b) - t(a);
      return t(b) - t(a);
    });
  }, [inStore, query, statuses, sort]);

  const summary = useMemo(() => {
    if (!inStore.length) return null;
    const avg = inStore.reduce((s, r) => s + r.rating, 0) / inStore.length;
    const verified = Math.round((inStore.filter((r) => r.verified).length / inStore.length) * 100);
    return `${avg.toFixed(1)}★ average · ${verified}% verified purchases`;
  }, [inStore]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  async function setReviewStatus(id: string, next: ReviewStatus) {
    setSaving(id);
    // Optimistic — a moderation queue should feel instant.
    const before = rows;
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, status: next } : r)));
    try {
      const res = await fetch(`/api/product-reviews/${id}`, {
        method: "PATCH",
        headers: { ...(await authHeader()), "Content-Type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        onError(json?.error ?? `Couldn't update that review (${res.status}). Try again.`);
        setRows(before);
      } else {
        onError(null);
      }
    } catch {
      onError("Couldn't update that review — check your connection and try again.");
      setRows(before);
    } finally {
      setSaving(null);
    }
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
          placeholder="Search review, name, email, product…"
        />
        <MultiSelectFilter
          selected={statuses}
          onChange={(v) => {
            setStatusSel(STATUS_KEYS.filter((k) => v.includes(k)));
            resetPage();
          }}
          options={STATUS_KEYS.map((k) => ({ value: k, label: `${STATUS_LABEL[k]} (${counts[k]})` }))}
          placeholder={`All statuses (${counts.all})`}
          searchPlaceholder="Type a status…"
          noun="statuses"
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
          <ReviewLinksButton />
        </div>
      </div>

      <div className="glass-card overflow-x-auto">
        <table className="w-full text-xs">
          <GlassTableHead cols={COLS} />
          {loading ? (
            <SkeletonRows cols={COLS.length} />
          ) : notReady ? (
            <TableMessage cols={COLS.length} icon={<Star size={18} />} title="The reviews table isn't set up yet">
              Run the <span className="font-mono text-xs">product_reviews</span> migration (supabase db push). Reviews show up
              here as soon as customers start leaving them.
            </TableMessage>
          ) : rows.length === 0 ? (
            <TableMessage cols={COLS.length} icon={<Star size={18} />} title="No reviews yet">
              Use <span className="font-medium text-gray-700">Review links</span> (top right) for the order-insert QR code and
              email links.
            </TableMessage>
          ) : pageItems.length === 0 ? (
            <TableMessage
              cols={COLS.length}
              icon={pendingOnly && !query ? <Check size={18} /> : <Search size={18} />}
              title={pendingOnly && !query ? "All caught up" : "No reviews match"}
            >
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setStatusSel([]);
                  setStoreSel([]);
                  resetPage();
                }}
                className="text-sm font-medium text-ink underline-offset-2 hover:underline"
              >
                Show all reviews
              </button>
            </TableMessage>
          ) : (
            <tbody className="glass-rows">
              {pageItems.map((r) => {
                const open = openId === r.id;
                const busy = saving === r.id;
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
                      <td className="max-w-[360px] px-3 py-2.5">
                        <div className="truncate font-medium text-gray-900">{r.title || firstLine(r.body)}</div>
                        <div className="truncate text-gray-500">{r.title ? r.body : rest(r.body)}</div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <Stars rating={r.rating} />
                      </td>
                      <td className="max-w-[200px] px-3 py-2.5">
                        <div className="truncate text-gray-700">{r.product_name || "—"}</div>
                        {r.part ? <div className="font-mono text-[11px] text-gray-400">{r.part}</div> : null}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <div className="flex items-center gap-1 text-gray-700">
                          {r.display_name}
                          {r.verified ? (
                            <BadgeCheck size={13} className="text-blue-600" aria-label="Verified purchase" />
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <StoreBadge store={r.store} />
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-2.5 text-gray-500"
                        title={new Date(r.created_at).toLocaleString()}
                      >
                        {ago(r.created_at)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          {r.status === "pending" ? (
                            <>
                              <IconAction
                                label="Approve"
                                tone="approve"
                                disabled={busy}
                                onClick={() => void setReviewStatus(r.id, "approved")}
                              >
                                {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
                              </IconAction>
                              <IconAction
                                label="Reject"
                                disabled={busy}
                                onClick={() => void setReviewStatus(r.id, "rejected")}
                              >
                                <X size={13} />
                              </IconAction>
                            </>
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
                          <ReviewDetail
                            review={r}
                            busy={busy}
                            onStatus={(s) => void setReviewStatus(r.id, s)}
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
          summary={summary}
        />
      ) : null}
    </>
  );
}

function ReviewDetail({
  review: r,
  busy,
  onStatus,
}: {
  review: ProductReview;
  busy: boolean;
  onStatus: (s: ReviewStatus) => void;
}) {
  return (
    <div className="max-w-3xl space-y-3">
      <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
        <div className="flex items-center gap-2">
          <Stars rating={r.rating} size={14} />
          {r.title ? <span className="text-sm font-semibold text-gray-900">{r.title}</span> : null}
        </div>
        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-gray-700">{r.body}</p>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-xs sm:grid-cols-4">
        <Meta label="Email">
          <a href={`mailto:${r.email}`} className="text-gray-700 underline-offset-2 hover:underline">
            {r.email}
          </a>
        </Meta>
        <Meta label="Came from">{r.source ? SOURCE_LABEL[r.source] : "Direct visit"}</Meta>
        <Meta label="Purchase">
          {r.verified ? (
            <span className="inline-flex items-center gap-1 text-blue-700">
              <BadgeCheck size={12} /> Verified
            </span>
          ) : (
            "Not verified"
          )}
        </Meta>
        <Meta label="May we feature it?">
          {r.consent_feature ? (
            <span className="text-emerald-700">Yes</span>
          ) : (
            <span title="The customer didn't agree to be quoted">No — internal only</span>
          )}
        </Meta>
      </dl>

      <div className="flex flex-wrap items-center gap-1.5">
        {r.status !== "approved" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onStatus("approved")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-40"
          >
            <Check size={12} /> Approve
          </button>
        ) : null}
        {r.status !== "rejected" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onStatus("rejected")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-600 hover:border-gray-300 disabled:opacity-40"
          >
            <X size={12} /> Reject
          </button>
        ) : null}
        {r.status !== "pending" ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onStatus("pending")}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-500 hover:bg-white hover:text-gray-800 disabled:opacity-40"
          >
            <RotateCcw size={12} /> Back to pending
          </button>
        ) : null}
        <span className="ml-auto text-[11px] text-gray-400">
          Received {new Date(r.created_at).toLocaleString()}
          {r.reviewed_at && r.status !== "pending" ? ` · ${STATUS_LABEL[r.status].toLowerCase()} ${ago(r.reviewed_at)}` : ""}
        </span>
      </div>
    </div>
  );
}

function Meta({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wider text-gray-400">{label}</dt>
      <dd className="truncate text-gray-700">{children}</dd>
    </div>
  );
}

function IconAction({
  label,
  tone,
  disabled,
  onClick,
  children,
}: {
  label: string;
  tone?: "approve";
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        "inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition disabled:opacity-40",
        tone === "approve"
          ? "border-emerald-200 text-emerald-700 hover:bg-emerald-50"
          : "border-gray-200 text-gray-500 hover:bg-gray-100 hover:text-gray-800",
      )}
    >
      {children}
      {label}
    </button>
  );
}

function firstLine(body: string): string {
  const s = body.trim();
  const cut = s.search(/[.!?\n]/);
  return cut > 0 && cut < 80 ? s.slice(0, cut + 1) : s.slice(0, 80);
}

function rest(body: string): string {
  const s = body.trim();
  return s.slice(firstLine(s).length).trim();
}
