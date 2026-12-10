"use client";

import { ListSkeleton } from "@/components/Skeletons";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Download,
  Mail,
  MapPin,
  Phone,
} from "@/components/portal/icons";
import { downloadInvoice, downloadInvoicesTogether, SAVE_TOGETHER_MAX } from "@/components/portal/invoiceDownload";
import InvoiceViewer from "@/components/portal/InvoiceViewer";
import {
  portalGet,
  portalHref,
  usd,
  shortDate,
  customerStatus,
  type PortalContact,
  type PortalCustomer,
  type PortalOrder,
} from "@/components/portal/api";
import ChannelIcon from "@/components/portal/ChannelIcon";
import { properCase } from "@/lib/textCase";
import { useOpenBalances } from "@/components/portal/useOpenBalances";

/**
 * One customer, in depth.
 *
 * The list answers "who should I call"; this answers "what do I say when they
 * pick up" — the trend across four years, what they buy, what's in flight, and
 * how to reach them, without the rep having to hold three tabs open.
 */

const STATUS_LABEL: Record<string, string> = {
  active: "Active",
  at_risk: "At risk",
  churned: "Churned",
  none: "No orders",
};
const STATUS_CLASS: Record<string, string> = {
  active: "bg-emerald-50 text-emerald-700",
  at_risk: "bg-amber-50 text-amber-700",
  churned: "bg-rose-50 text-rose-700",
  none: "bg-gray-100 text-gray-500",
};

const YEARS = [2023, 2024, 2025, 2026] as const;

function pct(cur: number, prior: number): number | null {
  if (!prior) return null;
  return ((cur - prior) / Math.abs(prior)) * 100;
}

function daysSince(iso: string | null): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.floor((Date.now() - t) / 86_400_000);
}

export default function PortalCustomerDetail() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(String(params?.id ?? ""));

  const [customer, setCustomer] = useState<PortalCustomer | null>(null);
  const [contact, setContact] = useState<PortalContact | null>(null);
  const [ytdThrough, setYtdThrough] = useState<string | null>(null);
  const [orders, setOrders] = useState<PortalOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // What this customer owes FMG, from the A/R report accounting posts.
  const balances = useOpenBalances();

  useEffect(() => {
    if (!id) return;
    portalGet<{
      customer: PortalCustomer;
      contact: PortalContact | null;
      ytdThrough?: string;
    }>(`/api/portal/customers?id=${encodeURIComponent(id)}`)
      .then((d) => {
        setCustomer(d.customer);
        setContact(d.contact);
        setYtdThrough(d.ytdThrough ?? null);
      })
      .catch((e) => setError(e.message));
  }, [id]);

  /* Their orders, newest first. Searching by customer id would also match other
     fields, so this filters the agency-scoped list client-side. */
  useEffect(() => {
    if (!id) return;
    portalGet<{ orders: PortalOrder[] }>("/api/portal/orders")
      .then((d) => setOrders(d.orders.filter((o) => o.customerid === id)))
      .catch(() => setOrders([]));
  }, [id]);

  if (error) {
    return (
      <div className="space-y-4">
        <BackLink />
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      </div>
    );
  }

  if (!customer) {
    return (
      <div className="space-y-4">
        <BackLink />
        <div className="h-32 animate-pulse rounded-2xl bg-gray-100" />
        <div className="h-64 animate-pulse rounded-2xl bg-gray-100" />
      </div>
    );
  }

  const status = customerStatus(customer.last_order_date, customer.has_open_order);
  const since = daysSince(customer.last_order_date);

  /* The YTD story, like-for-like. Comparing partial 2026 against FULL-year 2025
     makes every account look like it's collapsing, which is why the old "vs
     2025" number read as noise. These line each year up to the same calendar
     date (2026 YTD vs 2025 YTD) and show how far into last year's total the
     account already is. */
  const ytd2026 = customer.ytd_2026 ?? 0;
  const ytd2025 = customer.ytd_2025 ?? 0;
  const ytdYoY = pct(ytd2026, ytd2025);
  const fullPrior = customer.sales_2025 ?? 0;
  const pctOfPrior = fullPrior > 0 ? (ytd2026 / fullPrior) * 100 : null;

  const peak = Math.max(
    ...YEARS.map((y) => customer[`sales_${y}` as const] ?? 0),
    1,
  );

  const address = [
    properCase(contact?.billto_address),
    [properCase(contact?.billto_city), contact?.billto_state, contact?.billto_zip]
      .filter(Boolean)
      .join(", "),
  ].filter(Boolean);

  const openOrders = orders?.filter(
    (o) => o.stage === "open" || o.stage === "estimate",
  );
  const completedOrders = orders?.filter((o) => o.stage === "completed");

  return (
    <div className="space-y-6">
      <BackLink />

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gray-50 text-gray-500">
            <ChannelIcon channel={customer.channel} size={20} />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold tracking-tight text-gray-900">
              {properCase(customer.name)}
            </h1>
            <p className="mt-0.5 text-sm text-gray-500">
              {customer.customerid}
              {customer.channel ? ` · ${customer.channel}` : ""}
              {customer.bill_to_state ? ` · ${customer.bill_to_state}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-col items-start gap-1.5 sm:items-end">
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-medium ${STATUS_CLASS[status]}`}
          >
            {STATUS_LABEL[status]}
          </span>
          {customer.has_open_order && (
            <span className="text-xs text-gray-500">
              Has an order in progress
            </span>
          )}
        </div>
      </div>

      {/* Contact + Sales by year, side by side (each ~half width) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch">
        {/* Contact */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-gray-900">Contact</h2>
          {contact ? (
            <div className="mt-3 space-y-2 text-sm">
              {contact.email && (
                <a
                  href={`mailto:${contact.email}`}
                  className="flex items-center gap-2 text-brand-700 hover:underline"
                >
                  <Mail size={14} className="shrink-0 text-gray-400" />
                  {contact.email}
                </a>
              )}
              {contact.phone && (
                <a
                  href={`tel:${contact.phone}`}
                  className="flex items-center gap-2 text-brand-700 hover:underline"
                >
                  <Phone size={14} className="shrink-0 text-gray-400" />
                  {contact.phone}
                </a>
              )}
              {address.length > 0 && (
                <div className="flex items-start gap-2 text-gray-600">
                  <MapPin size={14} className="mt-0.5 shrink-0 text-gray-400" />
                  <span>
                    {address.map((line) => (
                      <span key={line} className="block">
                        {line}
                      </span>
                    ))}
                  </span>
                </div>
              )}
              {!contact.email && !contact.phone && address.length === 0 && (
                <p className="text-gray-400">No contact details on file.</p>
              )}
            </div>
          ) : (
            <p className="mt-3 text-sm text-gray-400">
              No contact details on file.
            </p>
          )}
        </section>

        {/* Four-year trend — a bar per year beats a sparkline for four points */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-gray-900">Sales by year</h2>
          <div className="mt-4 space-y-2.5">
            {YEARS.map((y) => {
              const v = customer[`sales_${y}` as const] ?? 0;
              const isCurrent = y === 2026;
              return (
                <div key={y} className="flex items-center gap-3">
                  <span className="w-10 shrink-0 text-xs tabular-nums text-gray-500">
                    {y}
                  </span>
                  <div className="h-6 min-w-0 flex-1 overflow-hidden rounded-md bg-gray-50">
                    <div
                      className={`h-full rounded-md ${isCurrent ? "bg-brand-700" : "bg-gray-300"}`}
                      style={{ width: `${Math.max((v / peak) * 100, v > 0 ? 2 : 0)}%` }}
                    />
                  </div>
                  <span className="w-20 shrink-0 text-right text-sm tabular-nums text-gray-900">
                    {usd(v)}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-3 text-xs text-gray-400">
            2026 is year-to-date and will look short against complete years.
          </p>
        </section>
      </div>

      {/* Headline numbers — the YTD story, like-for-like against last year */}
      <div>
        <div className={`grid grid-cols-2 gap-3 ${balances.asOf ? "lg:grid-cols-5" : "lg:grid-cols-4"}`}>
          {balances.asOf &&
            (() => {
              const b = balances.byCustomer.get(id);
              return (
                <Link href={portalHref("/portal/ar")} title="See all open balances" className="block">
                  <Stat
                    label="Open balance"
                    value={b ? usd(b.total) : "$0"}
                    sub={b ? (b.pastDue > 0 ? `${usd(b.pastDue)} past due` : "none past due") : "nothing owed"}
                    tone={b && b.pastDue > 0 ? "bad" : undefined}
                  />
                </Link>
              );
            })()}
          <Stat
            label="2026 YTD"
            value={usd(ytd2026)}
            sub={ytdThrough ? `through ${ytdThrough}` : undefined}
          />
          <Stat
            label="vs 2025 YTD"
            value={
              ytdYoY === null ? "—" : `${ytdYoY >= 0 ? "+" : ""}${ytdYoY.toFixed(0)}%`
            }
            tone={ytdYoY === null ? undefined : ytdYoY >= 0 ? "good" : "bad"}
            sub={`${usd(ytd2025)} prior YTD`}
          />
          <Stat
            label="% of 2025"
            value={pctOfPrior === null ? "—" : `${pctOfPrior.toFixed(0)}%`}
            sub={`of ${usd(fullPrior)} full year`}
          />
          <Stat
            label="Last order"
            value={shortDate(customer.last_order_date)}
            sub={since === null ? undefined : `${since} days ago`}
            tone={since !== null && since > 180 ? "bad" : undefined}
          />
        </div>
        <p className="mt-2 text-xs text-gray-400">
          YTD compares Jan 1–{ytdThrough ?? "today"} of each year. Lifetime{" "}
          {usd(customer.lifetime_revenue)} across{" "}
          {(customer.lifetime_orders ?? 0).toLocaleString()} orders.
        </p>
      </div>

      {/* Open orders: click one for its invoice, tick several to save together */}
      <OrdersSection
        title="Open orders"
        subtitle="Estimates and orders not yet completed."
        orders={openOrders}
        emptyText="No open orders."
      />

      {/* Completed orders: same */}
      <OrdersSection
        title="Completed orders"
        subtitle="Fulfilled and closed orders."
        orders={completedOrders}
        emptyText="No completed orders yet."
        limit={15}
        allOrdersHref={portalHref(
          `/portal/orders?q=${encodeURIComponent(customer.name)}`,
        )}
      />
    </div>
  );
}

/**
 * A titled list of the customer's orders. Clicking a row opens its invoice,
 * with Previous / Next through the list; ticking rows offers "Save together"
 * (one document with a summary page). `orders === undefined` = still loading.
 */
function OrdersSection({
  title,
  subtitle,
  orders,
  emptyText,
  limit,
  allOrdersHref,
}: {
  title: string;
  subtitle: string;
  orders: PortalOrder[] | undefined;
  emptyText: string;
  limit?: number;
  allOrdersHref?: string;
}) {
  const shown = useMemo(() => (limit ? orders?.slice(0, limit) : orders) ?? [], [orders, limit]);
  const hidden = orders && limit ? Math.max(orders.length - limit, 0) : 0;
  // Only orders with a number have an invoice to open or save.
  const walkable = useMemo(() => shown.filter((o) => !!o.num), [shown]);

  const [openNum, setOpenNum] = useState<string | null>(null);
  const openIndex = openNum ? walkable.findIndex((o) => o.num === openNum) : -1;

  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Shift + click ticks (or unticks) the whole run back to the last box used.
  const lastPick = useRef<string | null>(null);
  const shiftDown = useRef(false);

  function toggle(num: string) {
    setSaveError(null);
    const turnOn = !picked.has(num);
    const from = shiftDown.current && lastPick.current ? walkable.findIndex((o) => o.num === lastPick.current) : -1;
    const to = walkable.findIndex((o) => o.num === num);
    const run = from >= 0 && to >= 0 ? walkable.slice(Math.min(from, to), Math.max(from, to) + 1).map((o) => o.num!) : [num];
    setPicked((prev) => {
      const next = new Set(prev);
      for (const n of run) {
        if (turnOn) next.add(n);
        else next.delete(n);
      }
      return next;
    });
    lastPick.current = num;
  }

  const pickedOrders = walkable.filter((o) => picked.has(o.num!));
  const allPicked = walkable.length > 0 && pickedOrders.length === walkable.length;

  async function saveTogether() {
    if (pickedOrders.length > SAVE_TOGETHER_MAX) {
      setSaveError(`That's ${pickedOrders.length} invoices. Save ${SAVE_TOGETHER_MAX} or fewer at a time: untick some and try again.`);
      return;
    }
    setSaving(true);
    setSaveError(await downloadInvoicesTogether(pickedOrders.map((o) => ({ num: o.num!, total: o.totalprice ?? 0 }))));
    setSaving(false);
  }

  const box = "h-4 w-4 cursor-pointer rounded border-gray-300 accent-[var(--color-brand-700)]";

  return (
    <section className="overflow-hidden rounded-2xl border border-gray-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3.5">
        <div className="flex items-center gap-3">
          {walkable.length > 1 && (
            <input
              type="checkbox"
              aria-label={`Select every order under ${title}`}
              title="Select all of these"
              className={box}
              checked={allPicked}
              onChange={(e) => {
                setSaveError(null);
                setPicked(e.target.checked ? new Set(walkable.map((o) => o.num!)) : new Set());
              }}
            />
          )}
          <div>
            <h2 className="text-sm font-semibold text-gray-900">
              {title}
              {orders && orders.length > 0 && (
                <span className="ml-1.5 text-xs font-normal text-gray-400">
                  {orders.length}
                </span>
              )}
            </h2>
            <p className="mt-0.5 text-xs text-gray-500">{subtitle}</p>
          </div>
        </div>
        {allOrdersHref && (
          <Link
            href={allOrdersHref}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-800"
          >
            All orders
            <ArrowRight size={12} />
          </Link>
        )}
      </div>

      {/* Save together: shows once an order is ticked */}
      {pickedOrders.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-gray-100 bg-brand-50/60 px-5 py-2.5">
          <div className="text-sm text-gray-700">
            <span className="font-semibold text-gray-900">
              {pickedOrders.length} invoice{pickedOrders.length === 1 ? "" : "s"} selected
            </span>
            <span className="text-gray-500">
              {" · "}
              {usd(pickedOrders.reduce((s, o) => s + (o.totalprice ?? 0), 0))} in all
            </span>
          </div>
          <div className="ml-auto flex items-center gap-3">
            <button
              onClick={() => {
                setPicked(new Set());
                setSaveError(null);
              }}
              className="text-xs font-medium text-gray-500 underline underline-offset-2 hover:text-gray-800"
            >
              Clear
            </button>
            <button
              onClick={saveTogether}
              disabled={saving}
              title="One document: a summary page that adds them up, then each invoice on its own page"
              className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-gray-700 disabled:cursor-wait disabled:opacity-60"
            >
              <Download size={14} />
              {saving ? "Gathering…" : "Save together"}
            </button>
          </div>
          {saveError && <p className="w-full text-xs text-red-600">{saveError}</p>}
        </div>
      )}

      {orders === undefined ? (
        <ListSkeleton rows={4} avatar={false} />
      ) : shown.length > 0 ? (
        <ul className="divide-y divide-gray-50">
          {shown.map((o) => (
            <li
              key={`${o.id}-${o.num}`}
              className={`flex items-center transition hover:bg-gray-50 ${o.num && picked.has(o.num) ? "bg-brand-50/70" : ""}`}
            >
              {/* Its own click target: ticking a row never opens the invoice. */}
              <div className="flex w-10 shrink-0 select-none items-center pl-5">
                {o.num && (
                  <input
                    type="checkbox"
                    aria-label={`Select order ${o.num}`}
                    title="Hold Shift and click another box to select everything in between"
                    className={box}
                    checked={picked.has(o.num)}
                    onClick={(e) => {
                      shiftDown.current = e.shiftKey;
                    }}
                    onChange={() => toggle(o.num!)}
                  />
                )}
              </div>
              <button
                onClick={() => o.num && setOpenNum(o.num)}
                disabled={!o.num}
                title={o.num ? "Open the invoice" : undefined}
                className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-2 pr-3 text-left"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium text-gray-900">{o.num ?? "—"}</div>
                  <div className="text-xs text-gray-500">
                    {o.status} · {shortDate(o.effective_date)}
                    {o.customerpo ? ` · PO ${o.customerpo}` : ""}
                  </div>
                </div>
                <div className="shrink-0 text-right text-sm tabular-nums text-gray-900">
                  {usd(o.totalprice)}
                </div>
              </button>
              {o.num && (
                <button
                  onClick={() => downloadInvoice(o.num!)}
                  title="Download invoice"
                  aria-label={`Download invoice for order ${o.num}`}
                  className="mr-3 shrink-0 rounded-md p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-800"
                >
                  <Download size={15} />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-6 text-sm text-gray-400">{emptyText}</p>
      )}

      {hidden > 0 && (
        <div className="border-t border-gray-100 px-5 py-2.5 text-xs text-gray-400">
          {hidden} more not shown{allOrdersHref ? " — see all orders" : ""}.
        </div>
      )}

      {/* Sent up to the portal shell: inside this card it would be clipped to
          the card (a frosted box holds its fixed children in). */}
      {openIndex >= 0 &&
        createPortal(
          <InvoiceViewer
            orders={walkable}
            index={openIndex}
            onIndex={(i) => setOpenNum(walkable[i]?.num ?? null)}
            onClose={() => setOpenNum(null)}
          />,
          document.querySelector(".portal-ni") ?? document.body,
        )}
    </section>
  );
}

function BackLink() {
  return (
    <Link
      href={portalHref("/portal/customers")}
      className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 transition hover:text-gray-900"
    >
      <ArrowLeft size={15} />
      My customers
    </Link>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "bad";
}) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white px-4 py-3">
      <div className="text-xs text-gray-400">{label}</div>
      <div
        className={`mt-0.5 text-lg font-semibold tabular-nums ${
          tone === "good"
            ? "text-emerald-600"
            : tone === "bad"
              ? "text-rose-600"
              : "text-gray-900"
        }`}
      >
        {value}
      </div>
      {sub && <div className="text-[11px] text-gray-400">{sub}</div>}
    </div>
  );
}
