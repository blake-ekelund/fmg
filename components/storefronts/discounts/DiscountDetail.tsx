"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, List, Loader2, Pause, Pencil, Play, Trash2, X } from "lucide-react";
import clsx from "clsx";
import { ListSkeleton } from "@/components/Skeletons";
import {
  BRAND_LABEL,
  STATUS_CHIP,
  STATUS_LABEL,
  ZERO_METRIC,
  authHeader,
  dateWindowLabel,
  discountLabel,
  fmtDate,
  fmtMoney,
  scopeSentence,
  statusOf,
  type Batch,
  type CodeMetrics,
  type Discount,
  type DiscountOrder,
} from "./shared";

/**
 * Everything about one code, in a drawer: what it is set to, how much it has
 * been used in each store, and the orders that used it. The table can only
 * show a code's totals; this is where "who used it?" gets answered.
 */
export default function DiscountDetail({
  discount: d,
  metrics,
  batch,
  busy,
  covered,
  onClose,
  onEdit,
  onToggle,
  onCodes,
  onDelete,
  readOnly = false,
}: {
  /** Another dialog is open on top of the drawer. */
  covered: boolean;
  discount: Discount;
  metrics: CodeMetrics | undefined;
  batch: Batch | undefined;
  /** The pause / activate request is in flight. */
  busy: boolean;
  onClose: () => void;
  onEdit: () => void;
  onToggle: () => void;
  onCodes: () => void;
  onDelete: () => void;
  /** View-only roles: the drawer shows everything but offers no changes. */
  readOnly?: boolean;
}) {
  const [orders, setOrders] = useState<DiscountOrder[] | null>(null);
  const [ordersConnected, setOrdersConnected] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    // The page keys this drawer by code id, so state starts fresh per code.
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/storefront-discounts?ordersFor=${encodeURIComponent(d.id)}`, {
          headers: await authHeader(),
        });
        const json = await res.json().catch(() => null);
        if (cancelled) return;
        if (!res.ok) {
          setOrdersError(json?.error ?? `Couldn't load orders (${res.status})`);
          setOrders([]);
          return;
        }
        setOrders((json?.orders as DiscountOrder[]) ?? []);
        setOrdersConnected(json?.ordersConnected !== false);
      } catch (e) {
        if (cancelled) return;
        setOrdersError(e instanceof Error ? e.message : String(e));
        setOrders([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [d.id]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // A dialog opened from here (edit, codes, delete) owns Escape while it's up.
      if (e.key === "Escape" && !covered) onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, covered]);

  function copyCode() {
    void navigator.clipboard.writeText(d.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  const status = statusOf(d);
  const m = metrics ?? { all: ZERO_METRIC, sassy: ZERO_METRIC, ni: ZERO_METRIC };
  const total = batch?.total ?? 0;
  const redeemed = batch?.redeemed ?? 0;
  const pct = total > 0 ? Math.round((redeemed / total) * 100) : 0;

  const storeRows = (
    [
      ["Sassy", m.sassy, d.brand !== "NI"],
      ["NI", m.ni, d.brand !== "Sassy"],
    ] as const
  ).filter(([, , applies]) => applies);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside
        className="flex h-full w-full max-w-md flex-col bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Discount code ${d.code}`}
      >
        {/* Header */}
        <div className="border-b border-line px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <code className="rounded-md bg-brand-900 px-2.5 py-1 font-mono text-sm font-semibold tracking-wide text-white">
                  {d.code}
                </code>
                {!d.unique_codes ? (
                  <button
                    type="button"
                    onClick={copyCode}
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium text-ink-muted transition hover:bg-surface-muted hover:text-ink"
                  >
                    {copied ? <Check size={12} /> : <Copy size={12} />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                ) : null}
                <span className={clsx("rounded-full border px-2 py-0.5 text-[11px] font-medium", STATUS_CHIP[status])}>
                  {STATUS_LABEL[status]}
                </span>
              </div>
              <p className="mt-2 text-sm font-medium text-ink">{discountLabel(d)}</p>
              <p className="text-xs text-ink-muted">
                {BRAND_LABEL[d.brand]} · {dateWindowLabel(d)}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-surface-muted hover:text-ink"
            >
              <X size={16} />
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {readOnly ? null : (
            <>
            <DrawerButton onClick={onEdit}>
              <Pencil size={12} /> Edit
            </DrawerButton>
            <DrawerButton onClick={onToggle} disabled={busy}>
              {busy ? (
                <Loader2 size={12} className="animate-spin" />
              ) : d.active ? (
                <Pause size={12} />
              ) : (
                <Play size={12} />
              )}
              {d.active ? "Pause" : "Activate"}
            </DrawerButton>
            </>
            )}
            {d.unique_codes ? (
              <DrawerButton onClick={onCodes}>
                <List size={12} /> Codes
              </DrawerButton>
            ) : null}
            <button
              type="button"
              hidden={readOnly}
              onClick={onDelete}
              aria-label={`delete ${d.code}`}
              className="ml-auto inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-muted transition hover:bg-critical-soft hover:text-critical"
            >
              <Trash2 size={12} /> Delete
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* Settings */}
          <section>
            <SectionTitle>Settings</SectionTitle>
            <dl className="mt-2 divide-y divide-line rounded-lg border border-line text-sm">
              <Row label="Gives">{discountLabel(d)}</Row>
              {d.kind !== "free_shipping" ? <Row label="Applies to">{scopeSentence(d)}</Row> : null}
              <Row label="Minimum order">{d.min_subtotal ? fmtMoney(d.min_subtotal) : "None"}</Row>
              <Row label="Dates">
                {d.starts_at || d.ends_at ? (
                  <>
                    {d.starts_at ? fmtDate(d.starts_at) : "Now"} – {d.ends_at ? fmtDate(d.ends_at) : "no end"}
                  </>
                ) : (
                  "Always on"
                )}
              </Row>
              <Row label="Per customer">
                {d.unique_codes
                  ? "Each code works once"
                  : d.per_customer_limit
                    ? `${d.per_customer_limit} use${d.per_customer_limit === 1 ? "" : "s"}`
                    : "Unlimited"}
              </Row>
              <Row label="Type">{d.unique_codes ? "Single-use codes" : "One code for everyone"}</Row>
              {d.note ? <Row label="Note">{d.note}</Row> : null}
              <Row label="Created">{fmtDate(d.created_at)}</Row>
            </dl>
          </section>

          {/* Usage */}
          <section>
            <SectionTitle>Usage</SectionTitle>
            {d.unique_codes ? (
              <div className="mt-2 rounded-lg border border-line px-3 py-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-sm text-ink">
                    <span className="text-lg font-semibold tabular-nums">{redeemed.toLocaleString()}</span>
                    <span className="text-ink-muted"> of {total.toLocaleString()} codes redeemed</span>
                  </span>
                  <span className="text-xs tabular-nums text-ink-muted">{pct}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-sunken">
                  <div className="h-full rounded-full bg-brand-700" style={{ width: `${pct}%` }} />
                </div>
                {total === 0 ? (
                  <p className="mt-2 text-xs text-ink-muted">
                    No codes generated yet — use <span className="font-medium text-ink-secondary">Codes</span> above.
                  </p>
                ) : null}
              </div>
            ) : (
              <>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <Stat label="Uses" value={m.all.uses.toLocaleString()} />
                  <Stat label="Spent" value={fmtMoney(m.all.spent)} />
                  <Stat label="Discount given" value={fmtMoney(m.all.discount)} warn />
                </div>
                {storeRows.length > 1 && m.all.uses > 0 ? (
                  <table className="mt-2 w-full text-xs">
                    <thead>
                      <tr className="text-left text-ink-subtle">
                        <th className="py-1 font-medium">Store</th>
                        <th className="py-1 text-right font-medium">Uses</th>
                        <th className="py-1 text-right font-medium">Spent</th>
                        <th className="py-1 text-right font-medium">Given</th>
                      </tr>
                    </thead>
                    <tbody>
                      {storeRows.map(([name, s]) => (
                        <tr key={name} className="border-t border-line text-ink-secondary">
                          <td className="py-1.5">{name}</td>
                          <td className="py-1.5 text-right tabular-nums">{s.uses.toLocaleString()}</td>
                          <td className="py-1.5 text-right tabular-nums">{fmtMoney(s.spent)}</td>
                          <td className="py-1.5 text-right tabular-nums">{fmtMoney(s.discount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </>
            )}
          </section>

          {/* Orders */}
          <section>
            <SectionTitle>
              Orders
              {orders && orders.length > 0 ? (
                <span className="ml-1.5 font-normal normal-case tracking-normal text-ink-subtle">
                  {orders.length >= 200 ? "latest 200" : orders.length}
                </span>
              ) : null}
            </SectionTitle>
            {orders === null ? (
              <ListSkeleton
                rows={3}
                avatar={false}
                className="mt-2 rounded-lg border border-line"
                label="Loading orders…"
              />
            ) : ordersError ? (
              <p className="mt-2 text-xs text-critical">{ordersError}</p>
            ) : orders.length === 0 ? (
              <p className="mt-2 rounded-lg border border-dashed border-line px-3 py-6 text-center text-xs text-ink-muted">
                {ordersConnected
                  ? "No orders have used this code yet."
                  : "The storefront orders table isn't connected, so orders can't be listed."}
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                {orders.map((o) => (
                  <li key={`${o.id}-${o.code}`}>
                    <Link
                      href={`/storefronts/purchases/${o.id}`}
                      className="group flex items-center gap-3 px-3 py-2.5 transition hover:bg-surface-muted"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-sm text-ink">
                          <span className="truncate font-medium">{o.customer}</span>
                          <ArrowUpRight size={12} className="shrink-0 text-ink-subtle opacity-0 transition group-hover:opacity-100" />
                        </div>
                        <div className="truncate text-[11px] text-ink-muted">
                          {o.number != null ? `#${o.number} · ` : ""}
                          {o.created_at ? fmtDate(o.created_at) : ""}
                          {o.store ? ` · ${o.store === "ni" ? "NI" : o.store === "sassy" ? "Sassy" : o.store}` : ""}
                          {d.unique_codes ? <span className="font-mono"> · {o.code}</span> : null}
                        </div>
                      </div>
                      <div className="shrink-0 text-right">
                        <div className="text-sm tabular-nums text-ink">{fmtMoney(o.total)}</div>
                        {o.discount > 0 ? (
                          <div className="text-[11px] tabular-nums text-warning">−{fmtMoney(o.discount)}</div>
                        ) : null}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-subtle">{children}</h3>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-3 py-2">
      <dt className="w-28 shrink-0 text-xs text-ink-muted">{label}</dt>
      <dd className="min-w-0 flex-1 text-sm text-ink">{children}</dd>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-lg border border-line px-3 py-2">
      <div className={clsx("text-base font-semibold tabular-nums", warn ? "text-warning" : "text-ink")}>{value}</div>
      <div className="text-[10px] uppercase tracking-wider text-ink-subtle">{label}</div>
    </div>
  );
}

function DrawerButton({ onClick, disabled, children }: { onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-line-strong hover:text-ink disabled:opacity-50"
    >
      {children}
    </button>
  );
}
