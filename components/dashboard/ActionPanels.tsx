"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Headphones,
  Landmark,
  MessageSquareText,
  RotateCw,
  Send,
  Star,
  ShoppingBag,
  Store,
  X,
  type LucideIcon,
} from "lucide-react";
import type { DashboardAccounting } from "@/lib/dashboardAccounting";
import type {
  OverviewApproval,
  OverviewFailedPost,
  OverviewReview,
  OverviewOrder,
  OverviewTicket,
} from "@/lib/dashboardOverview";

/**
 * The dashboard's three work queues: recent orders, open support tickets and
 * wholesale applications waiting on a decision. Each is a short list with the
 * action on the row and a link to the full page.
 */

/* ─── Shared bits ─── */

function ago(ts: string | null): string {
  if (!ts) return "";
  const ms = Date.now() - new Date(ts).getTime();
  if (Number.isNaN(ms)) return "";
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const d = Math.round(hr / 24);
  if (d < 14) return `${d}d ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function money(n: number): string {
  return "$" + n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

function storeLabel(store: string | null): string {
  if (store === "ni") return "NI";
  if (store === "sassy") return "Sassy";
  return "";
}

function Panel({
  icon: Icon,
  title,
  count,
  countTone = "gray",
  href,
  linkLabel,
  loading,
  children,
}: {
  icon: LucideIcon;
  title: string;
  count?: string;
  countTone?: "gray" | "amber" | "emerald";
  href: string;
  linkLabel: string;
  loading: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
        <Icon size={16} className="shrink-0 text-gray-400" />
        <h2 className="text-sm font-semibold text-gray-900">{title}</h2>
        {count && !loading && (
          <span
            className={clsx(
              "rounded-full px-2 py-0.5 text-[11px] font-semibold",
              countTone === "amber" && "bg-amber-100 text-amber-800",
              countTone === "emerald" && "bg-emerald-50 text-emerald-700",
              countTone === "gray" && "bg-gray-100 text-gray-600",
            )}
          >
            {count}
          </span>
        )}
        <Link
          href={href}
          className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900"
        >
          {linkLabel}
          <ArrowRight size={12} />
        </Link>
      </header>
      {loading ? (
        <div className="space-y-2 p-4">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-9 animate-pulse rounded-lg bg-gray-50" />
          ))}
        </div>
      ) : (
        children
      )}
    </section>
  );
}

function AllClear({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-center gap-2 px-4 py-6 text-sm text-gray-500">
      <CheckCircle2 size={16} className="shrink-0 text-emerald-500" />
      {children}
    </div>
  );
}

/* ─── Orders waiting on Fishbowl entry ─── */

function sourceLabel(o: OverviewOrder): string {
  if (o.source === "faire") return "Faire";
  if (o.source === "markettime") return "MarketTime";
  return o.channel === "wholesale" ? "Wholesale" : "Retail";
}

export function RecentOrdersPanel({
  orders,
  newCount,
  loading,
}: {
  orders: OverviewOrder[];
  newCount: number;
  loading: boolean;
}) {
  return (
    <Panel
      icon={ShoppingBag}
      title="Orders to enter in Fishbowl"
      count={newCount > 0 ? `${newCount} waiting` : undefined}
      countTone="amber"
      href="/storefronts/purchases"
      linkLabel="All orders"
      loading={loading}
    >
      {orders.length === 0 ? (
        <AllClear>Every order is in Fishbowl.</AllClear>
      ) : (
        <>
          <ul className="divide-y divide-gray-100">
            {orders.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/storefronts/purchases/${o.id}`}
                  className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-gray-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-gray-900">{o.who}</div>
                    <div className="truncate text-xs text-gray-500">
                      {[o.ref, sourceLabel(o), storeLabel(o.store), `placed ${ago(o.created_at)}`]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                    Needs Fishbowl
                  </span>
                  <span className="w-16 shrink-0 text-right text-sm font-semibold tabular-nums text-gray-900">
                    {money(o.total)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {newCount > orders.length && (
            <Link
              href="/storefronts/purchases"
              className="border-t border-gray-100 px-4 py-2 text-xs font-medium text-gray-500 hover:text-gray-900"
            >
              +{newCount - orders.length} more waiting
            </Link>
          )}
        </>
      )}
    </Panel>
  );
}

/* ─── Open support tickets ─── */

const MAX_TICKETS = 6;

export function SupportTicketsPanel({
  tickets,
  waiting,
  loading,
}: {
  tickets: OverviewTicket[];
  waiting: number;
  loading: boolean;
}) {
  const shown = tickets.slice(0, MAX_TICKETS);
  const more = tickets.length - shown.length;
  return (
    <Panel
      icon={Headphones}
      title="Open support tickets"
      count={
        waiting > 0 ? `${waiting} waiting` : tickets.length > 0 ? `${tickets.length} open` : undefined
      }
      countTone={waiting > 0 ? "amber" : "gray"}
      href="/customer-service"
      linkLabel="Customer Service"
      loading={loading}
    >
      {tickets.length === 0 ? (
        <AllClear>No customers are waiting on a person.</AllClear>
      ) : (
        <>
          <ul className="divide-y divide-gray-100">
            {shown.map((t) => {
              const isWaiting = t.status === "needs_human";
              return (
                <li key={t.id}>
                  <Link
                    href={`/customer-service?open=${t.id}`}
                    className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-gray-50"
                  >
                    <span
                      className={clsx(
                        "h-2 w-2 shrink-0 rounded-full",
                        isWaiting ? "bg-amber-500" : t.agent_unread ? "bg-blue-500" : "bg-gray-300",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-gray-900">
                        {t.who}
                        {t.refund_requested && (
                          <span className="ml-2 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                            Refund
                          </span>
                        )}
                      </div>
                      <div className="truncate text-xs text-gray-500">
                        {[storeLabel(t.store), t.subject, ago(t.last_message_at)].filter(Boolean).join(" · ")}
                      </div>
                    </div>
                    <span
                      className={clsx(
                        "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
                        isWaiting ? "bg-amber-100 text-amber-800" : "bg-gray-100 text-gray-600",
                      )}
                    >
                      {isWaiting ? "Waiting" : t.agent_unread ? "Replied" : "Being helped"}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
          {more > 0 && (
            <Link
              href="/customer-service"
              className="border-t border-gray-100 px-4 py-2 text-xs font-medium text-gray-500 hover:text-gray-900"
            >
              +{more} more open
            </Link>
          )}
        </>
      )}
    </Panel>
  );
}

/* ─── Wholesale approvals ─── */

const MAX_APPROVALS = 6;

export function WholesaleApprovalsPanel({
  approvals,
  loading,
  onDecide,
}: {
  approvals: OverviewApproval[];
  loading: boolean;
  onDecide: (id: string, status: "approved" | "denied") => Promise<string | null>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeny, setConfirmDeny] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function decide(id: string, status: "approved" | "denied") {
    setBusyId(id);
    setError(null);
    const err = await onDecide(id, status);
    if (err) setError(err);
    setBusyId(null);
    setConfirmDeny(null);
  }

  const shown = approvals.slice(0, MAX_APPROVALS);
  const more = approvals.length - shown.length;

  return (
    <Panel
      icon={Store}
      title="Wholesale accounts to approve"
      count={approvals.length > 0 ? `${approvals.length} pending` : undefined}
      countTone="amber"
      href="/storefronts/accounts"
      linkLabel="All accounts"
      loading={loading}
    >
      {error && (
        <div className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</div>
      )}
      {approvals.length === 0 ? (
        <AllClear>No wholesale applications are waiting.</AllClear>
      ) : (
        <>
          <ul className="divide-y divide-gray-100">
            {shown.map((a) => {
              const busy = busyId === a.id;
              return (
                <li key={a.id} className="flex items-center gap-3 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-gray-900">{a.business_name}</div>
                    <div className="truncate text-xs text-gray-500">
                      {[
                        a.contact_name,
                        a.business_type,
                        a.expected_monthly_volume ? `${a.expected_monthly_volume}/mo` : null,
                        storeLabel(a.signup_store),
                        a.created_at ? `applied ${ago(a.created_at)}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  {confirmDeny === a.id ? (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(a.id, "denied")}
                        className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                      >
                        Confirm deny
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeny(null)}
                        className="rounded-lg px-2 py-1.5 text-[11px] font-medium text-gray-500 hover:text-gray-900"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => decide(a.id, "approved")}
                        className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
                      >
                        <Check size={12} /> {busy ? "Saving…" : "Approve"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setConfirmDeny(a.id)}
                        aria-label={`Deny ${a.business_name}`}
                        className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-rose-300 hover:text-rose-700 disabled:opacity-50"
                      >
                        <X size={12} /> Deny
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {more > 0 && (
            <Link
              href="/storefronts/accounts"
              className="border-t border-gray-100 px-4 py-2 text-xs font-medium text-gray-500 hover:text-gray-900"
            >
              +{more} more pending
            </Link>
          )}
        </>
      )}
    </Panel>
  );
}

/* ─── Product reviews awaiting moderation ─── */

function Stars({ rating }: { rating: number | null }) {
  const n = Math.max(0, Math.min(5, Math.round(rating ?? 0)));
  return (
    <span className="inline-flex shrink-0 items-center gap-px" aria-label={`${n} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={11}
          className={i <= n ? "fill-amber-400 text-amber-400" : "fill-gray-200 text-gray-200"}
        />
      ))}
    </span>
  );
}

export function ReviewsPanel({
  reviews,
  pending,
  loading,
  onModerate,
}: {
  reviews: OverviewReview[];
  pending: number;
  loading: boolean;
  onModerate: (id: string, status: "approved" | "rejected") => Promise<string | null>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function moderate(id: string, status: "approved" | "rejected") {
    setBusyId(id);
    setError(null);
    const err = await onModerate(id, status);
    if (err) setError(err);
    setBusyId(null);
  }

  const more = pending - reviews.length;
  return (
    <Panel
      icon={MessageSquareText}
      title="Reviews to approve"
      count={pending > 0 ? `${pending} pending` : undefined}
      countTone="amber"
      href="/storefronts/reviews"
      linkLabel="All reviews"
      loading={loading}
    >
      {error && (
        <div className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</div>
      )}
      {reviews.length === 0 ? (
        <AllClear>No reviews are waiting.</AllClear>
      ) : (
        <>
          <ul className="divide-y divide-gray-100">
            {reviews.map((r) => {
              const busy = busyId === r.id;
              const text = [r.title, r.body].filter(Boolean).join(" — ");
              return (
                <li key={r.id} className="px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Stars rating={r.rating} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-gray-900">
                      {r.product_name}
                    </span>
                  </div>
                  {text && <p className="mt-1 line-clamp-2 text-xs text-gray-600">{text}</p>}
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-xs text-gray-500">
                      {[
                        r.display_name || "A customer",
                        r.verified ? "verified buyer" : null,
                        storeLabel(r.store),
                        ago(r.created_at),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => moderate(r.id, "approved")}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
                    >
                      <Check size={12} /> {busy ? "Saving…" : "Approve"}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => moderate(r.id, "rejected")}
                      aria-label={`Reject the review of ${r.product_name}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-rose-300 hover:text-rose-700 disabled:opacity-50"
                    >
                      <X size={12} /> Reject
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {more > 0 && (
            <Link
              href="/storefronts/reviews"
              className="border-t border-gray-100 px-4 py-2 text-xs font-medium text-gray-500 hover:text-gray-900"
            >
              +{more} more pending
            </Link>
          )}
        </>
      )}
    </Panel>
  );
}

/* ─── Social posts that failed to publish ─── */

const MAX_FAILED_POSTS = 5;

function platformLabel(p: string): string {
  return p === "instagram" ? "Instagram" : p === "facebook" ? "Facebook" : p;
}

export function FailedPostsPanel({
  posts,
  loading,
  onRetry,
}: {
  posts: OverviewFailedPost[];
  loading: boolean;
  onRetry: (id: string) => Promise<string | null>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function retry(id: string) {
    setBusyId(id);
    setErrors((e) => ({ ...e, [id]: "" }));
    const err = await onRetry(id);
    if (err) setErrors((e) => ({ ...e, [id]: err }));
    setBusyId(null);
  }

  const shown = posts.slice(0, MAX_FAILED_POSTS);
  const more = posts.length - shown.length;
  return (
    <Panel
      icon={Send}
      title="Social posts that failed"
      count={posts.length > 0 ? `${posts.length} failed` : undefined}
      countTone="amber"
      href="/marketing/social"
      linkLabel="Social"
      loading={loading}
    >
      {posts.length === 0 ? (
        <AllClear>Every post went out.</AllClear>
      ) : (
        <>
          <ul className="divide-y divide-gray-100">
            {shown.map((p) => {
              const busy = busyId === p.id;
              const partial = p.status === "partial";
              const where = p.failedPlatforms.map(platformLabel).join(" + ");
              return (
                <li key={p.id} className="px-4 py-2.5">
                  <div className="truncate text-sm font-medium text-gray-900">
                    {p.caption || "Untitled post"}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-rose-700">
                    {errors[p.id] || p.error || "No reason was recorded."}
                  </p>
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="min-w-0 flex-1 truncate text-xs text-gray-500">
                      {[
                        p.brand,
                        where ? `${partial ? "didn't reach" : "failed on"} ${where}` : null,
                        ago(p.updated_at),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {!partial && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => retry(p.id)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-gray-900 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-gray-800 disabled:opacity-50"
                      >
                        <RotateCw size={12} className={busy ? "animate-spin" : undefined} />
                        {busy ? "Publishing…" : "Publish again"}
                      </button>
                    )}
                    <Link
                      href={`/marketing/social/${p.id}`}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-gray-300 hover:text-gray-900"
                    >
                      Open
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
          {more > 0 && (
            <Link
              href="/marketing/social"
              className="border-t border-gray-100 px-4 py-2 text-xs font-medium text-gray-500 hover:text-gray-900"
            >
              +{more} more
            </Link>
          )}
        </>
      )}
    </Panel>
  );
}

/* ─── Accounting: Amazon payouts, commissions, Faire payouts ─── */

function shortDate(ymd: string | null): string {
  if (!ymd) return "";
  return new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** Whole days from today to a yyyy-mm-dd (negative = past). */
function daysFromToday(ymd: string): number {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12).getTime();
  return Math.round((new Date(`${ymd}T12:00:00`).getTime() - today) / 86_400_000);
}

function dueText(ymd: string | null): { text: string; overdue: boolean } {
  if (!ymd) return { text: "No due date", overdue: false };
  const n = daysFromToday(ymd);
  if (n < 0) return { text: `Overdue · was due ${shortDate(ymd)}`, overdue: true };
  if (n === 0) return { text: "Due today", overdue: false };
  return { text: `Due ${shortDate(ymd)} · in ${n} day${n > 1 ? "s" : ""}`, overdue: false };
}

function AccountingRow({
  title,
  detail,
  tone = "gray",
  children,
}: {
  title: string;
  detail: string;
  tone?: "gray" | "rose";
  children: ReactNode;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-gray-900">{title}</div>
        <div className={clsx("truncate text-xs", tone === "rose" ? "font-medium text-rose-700" : "text-gray-500")}>
          {detail}
        </div>
      </div>
      {children}
    </li>
  );
}

const rowLink =
  "inline-flex shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-gray-300 hover:text-gray-900";

export function AccountingPanel({
  accounting,
  loading,
  onCommissionPaid,
}: {
  accounting: DashboardAccounting | null;
  loading: boolean;
  onCommissionPaid: (taskId: string) => Promise<string | null>;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function paid(taskId: string) {
    setBusyId(taskId);
    setError(null);
    const err = await onCommissionPaid(taskId);
    if (err) setError(err);
    setBusyId(null);
  }

  const amazon = accounting?.amazon ?? [];
  const commissions = accounting?.commissions ?? [];
  const faire = accounting?.faire ?? null;
  const faireOpen = faire ? faire.recentCount + faire.olderCount : 0;
  const dueCount = amazon.length + commissions.length + (faireOpen > 0 ? 1 : 0);

  return (
    <Panel
      icon={Landmark}
      title="Accounting"
      count={dueCount > 0 ? `${dueCount} to do` : undefined}
      countTone="amber"
      href="/accounting/amazon-payments"
      linkLabel="Accounting"
      loading={loading}
    >
      {error && (
        <div className="border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{error}</div>
      )}
      {dueCount === 0 ? (
        <AllClear>Nothing is due.</AllClear>
      ) : (
        <ul className="divide-y divide-gray-100">
          {commissions.map((c) => {
            const due = dueText(c.dueDate);
            const busy = busyId === c.taskId;
            return (
              <AccountingRow
                key={c.taskId}
                title={`Pay commissions · ${c.period}`}
                detail={due.text}
                tone={due.overdue ? "rose" : "gray"}
              >
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => paid(c.taskId)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-green-700 disabled:opacity-50"
                >
                  <Check size={12} /> {busy ? "Saving…" : "Mark paid"}
                </button>
              </AccountingRow>
            );
          })}

          {amazon.map((a) => (
            <AccountingRow
              key={a.label}
              title="Amazon payout to enter"
              detail={`${a.label} · deposit expected ${shortDate(a.expectedDeposit)}${a.kind === "gap" ? " · skipped period" : ""}`}
            >
              <Link href="/accounting/amazon-payments" className={rowLink}>
                Upload
              </Link>
            </AccountingRow>
          ))}

          {faire && faireOpen > 0 && (
            <AccountingRow
              title={
                faire.recentCount > 0
                  ? `Faire payouts · ${faire.recentCount} to enter (${money(faire.recentTotal)})`
                  : `Faire payouts · ${faire.olderCount} older to enter`
              }
              detail={[
                faire.recentCount > 0 ? "Last 30 days, not in QuickBooks yet" : "Not in QuickBooks yet",
                faire.recentCount > 0 && faire.olderCount > 0 ? `${faire.olderCount} older also open` : null,
                faire.latestDate ? `latest ${shortDate(faire.latestDate)}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            >
              <Link href="/accounting/faire-payouts" className={rowLink}>
                Open
              </Link>
            </AccountingRow>
          )}
        </ul>
      )}
    </Panel>
  );
}
