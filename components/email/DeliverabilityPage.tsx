"use client";

import { useEffect, useMemo, useState } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  CartesianGrid,
} from "recharts";
import { MailX, MailMinus, AlertOctagon, Search, ShieldOff, Link2Off, ChevronLeft, ChevronRight, X } from "lucide-react";
import clsx from "clsx";
import { supabase } from "@/lib/supabaseClient";
import PageMeta from "@/components/PageMeta";
import { TableSkeleton } from "@/components/Skeletons";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";

/* One row of /api/email/suppressions — a person we must not email again. */
type Suppression = {
  email: string;
  source: string; // link | manual | bounce | complaint
  reason: string | null;
  created_at: string;
  customer_type: string | null;
  customer_ref: string | null;
  customer_name: string | null;
  /** The customer record now carries a DIFFERENT address than the suppressed
      one (fixed in Fishbowl) — sends to the new address work normally. */
  address_changed?: boolean;
};

const SOURCE_META: Record<string, { label: string; chip: string; bar: string }> = {
  link: { label: "Unsubscribed", chip: "bg-indigo-50 text-indigo-700", bar: "#6366f1" },
  manual: { label: "Manual", chip: "bg-gray-100 text-gray-600", bar: "#94a3b8" },
  bounce: { label: "Bounced", chip: "bg-rose-50 text-rose-700", bar: "#f43f5e" },
  complaint: { label: "Complained", chip: "bg-amber-50 text-amber-700", bar: "#f59e0b" },
};

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { name: string; value: number; color: string }[]; label?: string }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-white/95 backdrop-blur-sm border border-gray-200 rounded-xl shadow-lg px-4 py-3 text-xs">
      <div className="font-semibold text-gray-800 mb-1.5">{label}</div>
      {payload.filter((e) => e.value > 0).map((entry) => (
        <div key={entry.name} className="flex items-center gap-2 py-0.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ backgroundColor: entry.color }} />
          <span className="text-gray-500">{entry.name}:</span>
          <span className="font-semibold text-gray-800 tabular-nums">{entry.value.toLocaleString()}</span>
        </div>
      ))}
    </div>
  );
}

function KPI({ icon, label, value, color }: {
  icon: React.ReactNode;
  label: string;
  value: number;
  color: string;
}) {
  return (
    <div className="glass-card flex items-center gap-3 px-4 py-3">
      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${color}`}>{icon}</div>
      <div>
        <div className="text-[11px] font-medium uppercase tracking-wider text-ink-muted">{label}</div>
        <div className="text-xl font-bold tabular-nums text-ink">{value.toLocaleString()}</div>
      </div>
    </div>
  );
}

type SourceKey = "bounce" | "link" | "complaint" | "manual";
const SOURCE_KEYS: SourceKey[] = ["bounce", "link", "complaint", "manual"];
/** Anything that isn't a bounce, link unsubscribe or complaint counts as manual, as the totals do. */
const sourceOf = (r: Suppression): SourceKey =>
  r.source === "bounce" || r.source === "link" || r.source === "complaint" ? r.source : "manual";

type KindKey = "wholesale" | "d2c" | "unknown";
const KIND_KEYS: KindKey[] = ["wholesale", "d2c", "unknown"];
const KIND_LABEL: Record<KindKey, string> = { wholesale: "Wholesale", d2c: "D2C", unknown: "Not a known customer" };
const kindOf = (r: Suppression): KindKey =>
  !r.customer_name ? "unknown" : r.customer_type === "wholesale" ? "wholesale" : "d2c";

const PAGE_SIZE = 25;

export default function DeliverabilityPage() {
  const [rows, setRows] = useState<Suppression[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Each filter holds every choice ticked; none ticked means all.
  const [filter, setFilter] = useState<SourceKey[]>([]);
  const [kind, setKind] = useState<KindKey[]>([]);
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch("/api/email/suppressions", {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error ?? `Failed (${res.status})`);
        if (!cancelled) setRows((json.suppressions as Suppression[]) ?? []);
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "Failed to load");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const counts = useMemo(() => {
    const c = { total: rows.length, link: 0, bounce: 0, complaint: 0, manual: 0 };
    for (const r of rows) {
      if (r.source === "link") c.link++;
      else if (r.source === "bounce") c.bounce++;
      else if (r.source === "complaint") c.complaint++;
      else c.manual++;
    }
    return c;
  }, [rows]);

  /* Last 30 days, stacked by source. */
  const chartData = useMemo(() => {
    const days: Record<string, { day: string; link: number; bounce: number; complaint: number; manual: number }> = {};
    const now = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      days[key] = {
        day: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        link: 0, bounce: 0, complaint: 0, manual: 0,
      };
    }
    for (const r of rows) {
      const key = r.created_at.slice(0, 10);
      const bucket = days[key];
      if (!bucket) continue;
      if (r.source === "link") bucket.link++;
      else if (r.source === "bounce") bucket.bounce++;
      else if (r.source === "complaint") bucket.complaint++;
      else bucket.manual++;
    }
    return Object.values(days);
  }, [rows]);

  /* Why people leave — reason counts among link unsubscribes. */
  const reasons = useMemo(() => {
    const tally = new Map<string, number>();
    let withReason = 0;
    for (const r of rows) {
      if (r.source !== "link") continue;
      const reason = r.reason?.trim();
      if (!reason) continue;
      withReason++;
      tally.set(reason, (tally.get(reason) ?? 0) + 1);
    }
    return {
      withReason,
      noReason: counts.link - withReason,
      items: [...tally.entries()].sort((a, b) => b[1] - a[1]),
    };
  }, [rows, counts.link]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter.length && !filter.includes(sourceOf(r))) return false;
      if (kind.length && !kind.includes(kindOf(r))) return false;
      if (!q) return true;
      return (
        r.email.toLowerCase().includes(q) ||
        (r.customer_name ?? "").toLowerCase().includes(q) ||
        (r.reason ?? "").toLowerCase().includes(q)
      );
    });
  }, [rows, filter, kind, query]);

  const kindCounts = useMemo(() => {
    const c: Record<KindKey, number> = { wholesale: 0, d2c: 0, unknown: 0 };
    for (const r of rows) c[kindOf(r)]++;
    return c;
  }, [rows]);

  const filtersOn = query.trim() !== "" || filter.length + kind.length > 0;
  function clearFilters() {
    setQuery("");
    setFilter([]);
    setKind([]);
    setPage(0);
  }

  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageRows = visible.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const from = visible.length === 0 ? 0 : safePage * PAGE_SIZE + 1;
  const to = Math.min(visible.length, (safePage + 1) * PAGE_SIZE);

  return (
    <div className="px-4 md:px-8 py-4 md:py-5 space-y-3">
      <PageMeta
        title="Deliverability"
        description="Everyone we no longer email: unsubscribes, bounces, and spam complaints."
      />

      {/* Single-row toolbar, every control the same glass and height */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[220px] max-w-[400px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setPage(0); }}
            placeholder="Search name, email, reason…"
            aria-label="Search suppressed addresses"
            className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
          />
        </div>
        <MultiSelectFilter
          selected={filter}
          onChange={(v) => { setFilter(SOURCE_KEYS.filter((k) => v.includes(k))); setPage(0); }}
          options={SOURCE_KEYS.map((k) => ({ value: k, label: `${SOURCE_META[k].label} (${counts[k]})` }))}
          placeholder="All statuses"
          searchPlaceholder="Type a status…"
          noun="statuses"
          title="Filter by status"
        />
        <MultiSelectFilter
          selected={kind}
          onChange={(v) => { setKind(KIND_KEYS.filter((k) => v.includes(k))); setPage(0); }}
          options={KIND_KEYS.map((k) => ({ value: k, label: `${KIND_LABEL[k]} (${kindCounts[k]})` }))}
          placeholder="All customers"
          searchPlaceholder="Type a kind of customer…"
          noun="customer types"
          title="Filter by kind of customer"
        />
        {filtersOn && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
          >
            <X size={12} /> Clear filters
          </button>
        )}
      </div>

      {loadError && (
        <div className="glass-card px-4 py-3 text-sm text-red-700">{loadError}</div>
      )}

      {/* ─── KPI row ─── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KPI icon={<ShieldOff size={18} className="text-ink-muted" />} label="Total Suppressed" value={counts.total} color="bg-brand-900/5" />
        <KPI icon={<Link2Off size={18} className="text-indigo-500" />} label="Unsubscribed" value={counts.link + counts.manual} color="bg-indigo-50" />
        <KPI icon={<MailX size={18} className="text-rose-500" />} label="Bounced" value={counts.bounce} color="bg-rose-50" />
        <KPI icon={<AlertOctagon size={18} className="text-amber-500" />} label="Spam Complaints" value={counts.complaint} color="bg-amber-50" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        {/* ─── Suppressions over time ─── */}
        <div className="glass-card p-5 lg:col-span-3">
          <div className="text-sm font-semibold text-ink-secondary mb-3">Last 30 Days</div>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={chartData} barGap={2} barCategoryGap="20%">
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 10, fill: "#94a3b8" }} tickLine={false} axisLine={{ stroke: "#e2e8f0" }} interval="preserveStartEnd" />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} tickLine={false} axisLine={false} width={35} allowDecimals={false} />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(0,0,0,0.03)" }} />
              <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
              <Bar dataKey="link" name="Unsubscribed" stackId="s" fill={SOURCE_META.link.bar} maxBarSize={18} />
              <Bar dataKey="bounce" name="Bounced" stackId="s" fill={SOURCE_META.bounce.bar} maxBarSize={18} />
              <Bar dataKey="complaint" name="Complained" stackId="s" fill={SOURCE_META.complaint.bar} radius={[3, 3, 0, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* ─── Why people unsubscribe ─── */}
        <div className="glass-card p-5 lg:col-span-2">
          <div className="text-sm font-semibold text-ink-secondary mb-1">Why People Unsubscribe</div>
          <div className="text-[11px] text-ink-muted mb-3">
            {reasons.withReason} of {counts.link} gave a reason
          </div>
          {reasons.items.length === 0 ? (
            <div className="text-xs text-gray-400 py-6 text-center">No reasons collected yet.</div>
          ) : (
            <ul className="space-y-2.5">
              {reasons.items.map(([reason, n]) => {
                const pct = reasons.withReason > 0 ? Math.round((n / reasons.withReason) * 100) : 0;
                return (
                  <li key={reason}>
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="text-gray-700 min-w-0 truncate" title={reason}>{reason}</span>
                      <span className="shrink-0 tabular-nums font-semibold text-gray-800">{n}</span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
                      <div className="h-full rounded-full bg-indigo-400" style={{ width: `${pct}%` }} />
                    </div>
                  </li>
                );
              })}
              {reasons.noReason > 0 && (
                <li className="pt-1 text-[11px] text-gray-400">
                  + {reasons.noReason} unsubscribed without giving a reason
                </li>
              )}
            </ul>
          )}
        </div>
      </div>

      {/* ─── Suppressed customers table ─── */}
      <div className="glass-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="glass-table-head text-[10px] uppercase tracking-wider text-ink-muted">
                <th className="text-left px-4 py-2.5 font-medium">Customer</th>
                <th className="text-left px-4 py-2.5 font-medium">Email</th>
                <th className="text-left px-4 py-2.5 font-medium">Status</th>
                <th className="text-left px-4 py-2.5 font-medium">Reason / Detail</th>
                <th className="text-right px-4 py-2.5 font-medium whitespace-nowrap">When</th>
              </tr>
            </thead>
            {loading ? (
              <TableSkeleton cols={5} />
            ) : (
            <tbody className="glass-rows">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-muted">
                    {rows.length === 0 ? "Nobody is suppressed yet." : "No matches for these filters."}
                  </td>
                </tr>
              ) : (
                pageRows.map((r, i) => {
                  const meta = SOURCE_META[r.source] ?? SOURCE_META.manual;
                  return (
                    <tr
                      key={`${r.email}-${r.created_at}-${i}`}
                      className="transition-colors hover:bg-white/70"
                    >
                      <td className="px-4 py-2.5">
                        {r.customer_name ? (
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-medium text-ink truncate">{r.customer_name}</span>
                            {r.customer_type && (
                              <span className="shrink-0 rounded bg-gray-100 px-1 py-0.5 text-[9px] font-bold uppercase text-gray-500">
                                {r.customer_type === "wholesale" ? "WS" : "D2C"}
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-ink-subtle">Unknown</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-ink-secondary whitespace-nowrap">{r.email}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <span className={clsx("rounded-full px-2 py-0.5 text-[10px] font-semibold", meta.chip)}>
                            {meta.label}
                          </span>
                          {r.address_changed && (
                            <span
                              className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700"
                              title="The customer record now carries a different address than this one — emails to the new address send normally."
                            >
                              New email on file
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-ink-muted max-w-[320px]">
                        <span className="line-clamp-2">{r.reason || "—"}</span>
                      </td>
                      <td className="px-4 py-2.5 text-right text-ink-muted whitespace-nowrap tabular-nums">
                        {new Date(r.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            )}
          </table>
        </div>
        {filter.length === 1 && filter[0] === "bounce" && counts.bounce > 0 && (
          <div className="flex items-center gap-1.5 border-t border-brand-900/10 px-4 py-2.5 text-[11px] text-ink-muted">
            <MailMinus size={12} className="shrink-0" />
            These addresses hard-bounced: the mailbox no longer exists. Fix the address on the
            customer record (Fishbowl) to start reaching them again; the suppression matches by address, not customer.
          </div>
        )}
        {!loading && (
          <div className="glass-table-foot flex items-center justify-between px-4 py-2.5 text-xs text-ink-muted">
            <span>
              {visible.length === 0
                ? "No suppressed addresses"
                : `Showing ${from.toLocaleString()}–${to.toLocaleString()} of ${visible.length.toLocaleString()}`}
            </span>
            {pageCount > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPage(Math.max(0, safePage - 1))}
                  disabled={safePage === 0}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/90 bg-white/70 px-2 py-1 font-medium text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40"
                >
                  <ChevronLeft size={14} /> Prev
                </button>
                <span className="px-1">Page {safePage + 1} of {pageCount}</span>
                <button
                  type="button"
                  onClick={() => setPage(Math.min(pageCount - 1, safePage + 1))}
                  disabled={safePage >= pageCount - 1}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/90 bg-white/70 px-2 py-1 font-medium text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40"
                >
                  Next <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
