"use client";

import { useMemo } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, HeartPulse } from "lucide-react";
import type { CustomerKPIs, CustomerSummaryRow } from "./hooks/useDashboardCustomers";

/**
 * Customer health, one card per channel: how many customers are current, at
 * risk, and churned this year.
 *
 * The buckets are the same ones the Customers pages use (useDashboardCustomers):
 *   current   ordered in the last 180 days (or, wholesale, has an open order)
 *   at risk   last order 181–365 days ago
 *   churned   last order more than 365 days ago
 * "Churned this year" is the churned customers whose 365th day without an
 * order fell in the current calendar year — the ones lost this year, not the
 * whole backlog of long-gone accounts.
 */

const DAY_MS = 86_400_000;

function churnedThisYear(customers: CustomerSummaryRow[]): number {
  const yearStart = new Date(new Date().getFullYear(), 0, 1).getTime();
  let n = 0;
  for (const c of customers) {
    if (c.status !== "churned" || !c.last_order_date) continue;
    const churnedOn = new Date(c.last_order_date).getTime() + 365 * DAY_MS;
    if (churnedOn >= yearStart) n += 1;
  }
  return n;
}

type ChannelData = {
  customers: CustomerSummaryRow[];
  kpis: CustomerKPIs;
  loading: boolean;
};

function Stat({
  label,
  value,
  hint,
  dot,
}: {
  label: string;
  value: number;
  hint: string;
  dot: string;
}) {
  return (
    <div className="min-w-0 px-4 py-3">
      <div className="flex items-center gap-1.5 text-xs font-medium text-gray-500">
        <span className={clsx("h-2 w-2 shrink-0 rounded-full", dot)} />
        {label}
      </div>
      <div className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">
        {value.toLocaleString()}
      </div>
      <div className="mt-0.5 text-[11px] leading-snug text-gray-400">{hint}</div>
    </div>
  );
}

function ChannelCard({
  title,
  href,
  data,
}: {
  title: string;
  href: string;
  data: ChannelData;
}) {
  const churned = useMemo(() => churnedThisYear(data.customers), [data.customers]);
  const { active, at_risk } = data.kpis;
  const total = active + at_risk + churned;
  const share = (n: number) => (total > 0 ? (n / total) * 100 : 0);
  const year = new Date().getFullYear();

  return (
    <section className="rounded-xl border border-gray-200 bg-white">
      <header className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
        <HeartPulse size={16} className="shrink-0 text-gray-400" />
        <h2 className="text-sm font-semibold text-gray-900">{title} customer health</h2>
        <Link
          href={href}
          className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-gray-500 hover:text-gray-900"
        >
          Customers
          <ArrowRight size={12} />
        </Link>
      </header>

      {data.loading ? (
        <div className="p-4">
          <div className="h-20 animate-pulse rounded-lg bg-gray-50" />
        </div>
      ) : (
        <>
          <div className="grid grid-cols-3 divide-x divide-gray-100">
            <Stat label="Current" value={active} hint="Ordered in the last 180 days" dot="bg-emerald-500" />
            <Stat label="At risk" value={at_risk} hint="Last order 181–365 days ago" dot="bg-amber-500" />
            <Stat
              label={`Churned in ${year}`}
              value={churned}
              hint="Passed a year without ordering"
              dot="bg-rose-500"
            />
          </div>
          {total > 0 && (
            <div
              className="mx-4 mb-4 flex h-1.5 gap-0.5 overflow-hidden rounded-full"
              role="img"
              aria-label={`${active} current, ${at_risk} at risk, ${churned} churned in ${year}`}
            >
              <span className="rounded-full bg-emerald-500" style={{ width: `${share(active)}%` }} />
              <span className="rounded-full bg-amber-500" style={{ width: `${share(at_risk)}%` }} />
              <span className="rounded-full bg-rose-500" style={{ width: `${share(churned)}%` }} />
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function CustomerHealthSection({
  wholesale,
  d2c,
}: {
  wholesale: ChannelData;
  d2c: ChannelData;
}) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <ChannelCard title="Wholesale" href="/customers" data={wholesale} />
      <ChannelCard title="D2C" href="/customers/d2c" data={d2c} />
    </div>
  );
}
