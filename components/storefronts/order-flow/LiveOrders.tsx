"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight, ChevronRight, RefreshCw } from "lucide-react";
import { useWorkspaceNav } from "@/components/WorkspaceNav";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { channels, flowSteps, intake, type Channel, type Path, type StepId } from "@/lib/orderFlow";
import { FLOW_START, flowCutoff, stepRows, totals, type FlowItem, type FlowSnapshot, type State } from "@/lib/liveOrderFlow";
import styles from "./OrderFlow.module.css";

export type Queue = { step?: StepId; channel?: Channel; state?: State };
const labels = { attention: "Needs attention", waiting: "Waiting", verify: "Check externally" };
const states = Object.keys(labels) as State[];
const received: StepId[] = [...Object.values(intake), "report"];
const startLabel = new Date(FLOW_START).toLocaleDateString("en-US", {
  month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
});
const Context = createContext<{
  rows: FlowItem[];
  snapshot: FlowSnapshot | null;
  open: (queue: Queue) => void;
  message: string;
  selected?: Channel;
  stale: boolean;
} | null>(null);
const useLive = () => useContext(Context)!;

function useSnapshot() {
  const [snapshot, setSnapshot] = useState<FlowSnapshot | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const current = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    const timer = window.setTimeout(() => controller.abort(), 45_000);
    setBusy(true);
    try {
      const { data } = await supabaseBrowser().auth.getSession();
      if (!data.session) {
        setSnapshot(null);
        throw new Error();
      }
      const res = await fetch("/api/storefront-orders/flow", {
        cache: "no-store", signal: controller.signal,
        headers: { Authorization: "Bearer " + data.session.access_token },
      });
      if (res.status === 401 || res.status === 403) setSnapshot(null);
      if (!res.ok) throw new Error();
      const next: FlowSnapshot = await res.json();
      if (controller === current.current) {
        setSnapshot(next);
        setError("");
      }
    } catch {
      if (controller === current.current) setError("Refresh failed");
    } finally {
      window.clearTimeout(timer);
      if (controller === current.current) {
        current.current = null;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    const visible = () => { if (!document.hidden) void refresh(); };
    visible();
    const interval = window.setInterval(visible, 60_000);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
      current.current?.abort();
      current.current = null;
    };
  }, [refresh]);
  return { snapshot, refresh, busy, error };
}

function stamp(date: string) {
  return new Date(date).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function number(n: number) { return n.toLocaleString("en-US"); }
function count(rows: FlowItem[]) {
  const { orders, periods } = totals(rows);
  const known = number(orders) + (orders === 1 ? " order" : " orders");
  if (!periods) return known;
  return (orders ? known + " + " : "") + periods + (periods === 1 ? " period" : " periods");
}

function scopeRows(rows: FlowItem[], q: Queue) {
  if (q.step) return stepRows(rows, q.step);
  if (q.channel) return rows.filter((r) => r.channel === q.channel);
  if (q.state) return rows.filter((r) => r.state === q.state);
  return rows;
}

function unavailable(snapshot: FlowSnapshot | null, q: Queue, message: string) {
  if (!snapshot) return message;
  const access = q.channel === "amazon" || (q.step && ["fba", "report", "upload", "book", "amazonCash"].includes(q.step))
    ? snapshot.amazon : q.step === "faireCash" ? snapshot.faire : "ready";
  return access === "restricted" ? "Restricted" : access === "unavailable" ? "Unavailable" : "";
}

export function LiveOrders({ route, open, children }: {
  route?: { source: Channel; path: Path }; open: (queue: Queue) => void; children: ReactNode;
}) {
  const { snapshot, busy, error, refresh } = useSnapshot();
  const [days, setDays] = useState(0);
  const nav = useWorkspaceNav().flatMap((section) => section.items);
  const amazonAllowed = nav.some((item) => item.href === "/accounting/amazon-payments");
  const faireAllowed = nav.some((item) => item.href === "/accounting/faire-payouts");
  const view: FlowSnapshot | null = snapshot && {
    ...snapshot, amazon: amazonAllowed ? snapshot.amazon : "restricted",
    faire: faireAllowed ? snapshot.faire : "restricted",
  };
  const cutoff = view ? flowCutoff(view.asOf, days) : FLOW_START;
  const rows = (view?.items ?? []).filter((item) =>
    (!route || (item.channel === route.source && item.path === route.path)) &&
    (item.channel !== "amazon" || amazonAllowed) && item.date.slice(0, 10) >= cutoff
  ).map((item): FlowItem => !faireAllowed && item.payout
    ? { ...item, payout: undefined, step: "confirmFaire", state: "verify", reason: "Check the shipment and payout in Faire." } : item);
  const message = error ? "Unavailable" : "Loading…";
  const missing = unavailable(view, { channel: route?.source }, message);
  const showAmazon = !route || route.source === "amazon";
  const showFaire = !route || route.source === "faire";
  return (
    <Context.Provider value={{ rows, open, snapshot: view, message, selected: route?.source, stale: !!error }}>
      <section className={styles.live} aria-label="Live orders">
        <div className={styles.sync}>
          <span aria-live="polite">
            <strong data-error={!!error}>{error ? (view ? "Out of date" : "Orders unavailable") : view ? "Updated" : "Reading orders…"}</strong>
            {view && <> {stamp(view.asOf)} · Fishbowl sync {view.fishbowlAt ? stamp(view.fishbowlAt) : "unknown"}</>}
            {error && " · Retry or sign in again"}
          </span>
          <div>
            <select aria-label="Order date or Amazon period end" className="glass-input" value={days} onChange={(e) => setDays(Number(e.target.value))}>
              <option value="0">Since {startLabel}</option>
              {[7, 30, 90].map((n) => <option value={n} key={n}>Last {n} days</option>)}
            </select>
            <button type="button" className="glass-btn" disabled={busy} onClick={() => void refresh()}>
              <RefreshCw size={14} className={busy ? "animate-spin" : ""} />Refresh
            </button>
          </div>
        </div>
        <div className={styles.metrics}>
          {([undefined, ...states] as const).map((state) => {
            const group = scopeRows(rows, { state });
            return (
              <button type="button" data-state={state} key={state ?? "all"} onClick={() => open({ state })}
                disabled={!!missing} aria-haspopup="dialog">
                <span>{state ? labels[state] : "Orders in view"}<ChevronRight size={15} /></span>
                <strong>{missing || count(group)}</strong>
                <small>{missing ? "—" : group.length + (group.length === 1 ? " record" : " records")}</small>
              </button>
            );
          })}
        </div>
        <div className={styles.notes}>
          <span>Refreshes every minute. Order history starts {startLabel} (Central time).</span>
          {showAmazon && <span> Amazon periods use their end date. Only sales posted since {startLabel} count.</span>}
          {showAmazon && view?.amazon === "ready" && <span> Amazon counts cover reported sales only. {rows.some((r) => r.orderIds === null) && "Periods without order IDs are shown separately."}</span>}
          {showAmazon && view && view.amazon !== "ready" && <strong> Amazon Payments {view.amazon}. Amazon excluded.</strong>}
          {showFaire && view && view.faire !== "ready" && <strong> Faire payouts {view.faire}. Check in Faire.</strong>}
        </div>
      </section>
      {children}
    </Context.Provider>
  );
}

export function ChannelCount({ channel }: { channel: Channel }) {
  const { rows, snapshot, message } = useLive();
  return <small className={styles.sourceCount}>{unavailable(snapshot, { channel }, message) || count(scopeRows(rows, { channel }))}</small>;
}
export function ChannelButton({ channel, children }: { channel: Channel; children: ReactNode }) {
  const { open } = useLive();
  return <button className={styles.source} type="button" data-channel={channel} aria-haspopup="dialog"
    onClick={() => open({ channel })}>{children}</button>;
}

export function StepCount({ id }: { id: StepId }) {
  const { rows, snapshot, message, selected } = useLive();
  const group = stepRows(rows, id);
  const attention = group.filter((r) => r.state === "attention");
  const milestone = received.includes(id);
  const text = unavailable(snapshot, { step: id, channel: selected }, message);
  const mode = milestone ? "received" : attention.length ? "attention" : group.some((r) => r.state === "verify") ? "verify" : "";
  return (
    <span className={styles.count} data-kind={text ? "" : mode}>
      {text || (id === "report" ? group.length + (group.length === 1 ? " report" : " reports") : id === "upload" ? group.length + " missing"
        : count(group) + (id === "fba" ? " reported" : milestone ? " received" : ""))}
      {!text && mode === "attention" && id !== "upload" && <small>{attention.length} {id === "book" || id === "amazonCash" ? (attention.length === 1 ? "period " : "periods ") : ""}to review</small>}
      {!text && mode === "verify" && <small>Check externally</small>}
    </span>
  );
}

export function queueTitle(q: Queue) {
  return q.step ? flowSteps[q.step].title : q.channel ? channels[q.channel].name : q.state ? labels[q.state] : "Orders in view";
}

const team = (item: FlowItem) => flowSteps[item.step].task?.owner ?? "Operations";
function RecordLink({ item, step, query }: { item: FlowItem; step?: StepId; query: string }) {
  const amazon = item.channel === "amazon";
  const secondary = step && step === item.check;
  const reason = secondary ? (step === "mtCash" ? "Check the card capture or remittance. The import flag cannot confirm collection."
    : "Verify the Stripe payout and match the invoice.") : item.reason;
  const ids = item.orderIds;
  const matchingIds = query ? ids?.filter((id) => id.toLowerCase().includes(query)) : null;
  return (
    <li className={styles.record}>
      <div>
        <span data-state={item.state}>{labels[item.state]}</span>
        {item.state === "attention" && <span>{team(item)}</span>}
        <span>{channels[item.channel].name} · {item.date.slice(0, 10)}</span>
        {item.so && <span>SO {item.so}</span>}
        {item.po && <span>PO {item.po}</span>}
      </div>
      <Link href={item.href} prefetch={false} target="_blank" rel="noopener noreferrer">
        {item.ref}<ArrowUpRight size={15} aria-label="Open in new tab" />
      </Link>
      {item.payout && <Link href={item.payout} prefetch={false} target="_blank" rel="noopener noreferrer">Faire payment <ArrowUpRight size={14} /></Link>}
      <p><strong>{flowSteps[secondary ? step : item.step].title}</strong> · {reason}</p>
      {item.partialPeriod && <p>Only sales posted since {startLabel} count here. The link opens the full settlement.</p>}
      {amazon && (ids?.length ? (
        <details>
          <summary>{number(ids.length)} Amazon {ids.length === 1 ? "order" : "orders"} · View in Seller Central</summary>
          <div>{(matchingIds?.length ? matchingIds : ids).map((id) =>
            /^\d{3}-\d{7}-\d{7}$/.test(id) ? (
              <a key={id} href={"https://sellercentral.amazon.com/orders-v3/order/" + id}
                target="_blank" rel="noopener noreferrer">{id}<ArrowUpRight size={12} /></a>
            ) : <span key={id}>{id} </span>
          )}</div>
        </details>
      ) : <small>{ids ? "No sales in this date range" : "Order count unavailable for this period"}</small>)}
    </li>
  );
}

export function OrderQueue({ queue, preview = false }: { queue: Queue; preview?: boolean }) {
  const { rows, snapshot, message, selected, stale } = useLive();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<State | "all">("all");
  const [owner, setOwner] = useState("");
  const size = preview ? 5 : 20;
  const [limit, setLimit] = useState(size);
  const missing = unavailable(snapshot, { ...queue, channel: queue.channel ?? selected }, message);
  if (missing) return <p className={styles.notes}>{missing === "Restricted" ? "Your role does not include these payment records." : missing}</p>;
  const group = scopeRows(rows, queue);
  const query = search.toLowerCase().trim();
  const results = group.filter((item) => (!owner || owner === team(item)) && (filter === "all" || filter === item.state) &&
    (!query || [item.ref, item.po, item.so, item.id, channels[item.channel].name, item.reason, flowSteps[item.step].title]
      .some((v) => v?.toLowerCase().includes(query)) || item.orderIds?.some((id) => id.toLowerCase().includes(query))))
    .sort((a, b) => states.indexOf(a.state) - states.indexOf(b.state));
  return (
    <section className={styles.queue} aria-label="Matching orders">
      {stale && <p className={styles.notes} role="alert">Refresh failed. You’re seeing the last successful update.</p>}
      <div className={styles.queueFilters}>
        <input type="search" className="glass-input" aria-label="Search orders" placeholder="Search order, PO, SO or step" value={search}
          onChange={(e) => { setSearch(e.target.value); setLimit(size); }} />
        {queue.state === "attention" && (
          <select className="glass-input" value={owner} aria-label="Responsible team"
            onChange={(e) => { setOwner(e.target.value); setLimit(size); }}>
            <option value="">All teams</option>
            <option>Operations</option>
            <option>Accounting</option>
          </select>
        )}
        {!queue.state && (
          <select className="glass-input" value={filter} aria-label="Attention filter"
            onChange={(e) => { setFilter(e.target.value as State | "all"); setLimit(size); }}>
            <option value="all">All records</option>
            {states.map((s) => <option value={s} key={s}>{labels[s]}</option>)}
          </select>
        )}
      </div>
      <p role="status" className={styles.notes}>{count(results)} · {results.length} {results.length === 1 ? "record" : "records"} · Oldest first within each status</p>
      {queue.step === "bank" && <p className={styles.notes}>These entries have a QuickBooks mark. Bank confirmation is external.</p>}
      {(queue.step === "mtCash" || queue.step === "stripe" || queue.state === "verify") &&
        <p className={styles.notes}>External checks may already be complete. Verify them in the source system before taking action.</p>}
      {!results.length && <p className={styles.empty}>No matching records in this view.</p>}
      <ul>{results.slice(0, limit).map((item) => <RecordLink item={item} step={queue.step} query={query} key={item.channel + item.id} />)}</ul>
      {results.length > limit && <button className="glass-btn" type="button" onClick={() => setLimit(limit + 20)}>Show more</button>}
    </section>
  );
}
