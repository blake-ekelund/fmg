"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Headphones,
  ShoppingBag,
  Store,
  X,
  type LucideIcon,
} from "lucide-react";
import type {
  OverviewApproval,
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

/* ─── Recent orders ─── */

const ORDER_STATUS: Record<string, { label: string; tone: string }> = {
  new: { label: "New", tone: "bg-amber-100 text-amber-800" },
  processing: { label: "Processing", tone: "bg-blue-50 text-blue-700" },
  shipped: { label: "Shipped", tone: "bg-emerald-50 text-emerald-700" },
  cancelled: { label: "Cancelled", tone: "bg-gray-100 text-gray-500" },
};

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
      title="Recent orders"
      count={newCount > 0 ? `${newCount} new` : undefined}
      countTone="amber"
      href="/storefronts/purchases"
      linkLabel="All orders"
      loading={loading}
    >
      {orders.length === 0 ? (
        <div className="px-4 py-6 text-sm text-gray-500">No orders yet.</div>
      ) : (
        <ul className="divide-y divide-gray-100">
          {orders.map((o) => {
            const status = ORDER_STATUS[o.status] ?? { label: o.status, tone: "bg-gray-100 text-gray-600" };
            return (
              <li key={o.id}>
                <Link
                  href="/storefronts/purchases"
                  className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-gray-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-gray-900">
                      {o.number ? <span className="text-gray-400">#{o.number} </span> : null}
                      {o.who}
                    </div>
                    <div className="truncate text-xs text-gray-500">
                      {[sourceLabel(o), storeLabel(o.store), ago(o.created_at)].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <span className={clsx("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", status.tone)}>
                    {status.label}
                  </span>
                  <span className="w-16 shrink-0 text-right text-sm font-semibold tabular-nums text-gray-900">
                    {money(o.total)}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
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
      href="/storefronts/conversations"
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
                    href={`/storefronts/conversations?open=${t.id}`}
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
              href="/storefronts/conversations"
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
