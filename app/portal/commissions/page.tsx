"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { TableSkeleton } from "@/components/Skeletons";
import { portalGet, portalHref, usd, shortDate } from "@/components/portal/api";
import { Calendar, ChevronDown } from "@/components/portal/icons";
import { useOpenBalances } from "@/components/portal/useOpenBalances";
import { properCase } from "@/lib/textCase";
import type { CommissionMonth, CommissionStatement } from "@/lib/commissions";

/* The agency's commission, month by month: what each month's shipped orders
   earned, when it is paid, and whether it has been. An estimate from order
   data (rules in lib/commissions.ts); accounting's statement is final. */

type Data = CommissionStatement & { thisYear: number };

const cents = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const monthName = (ym: string) =>
  new Date(`${ym}-15T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const day = (ymd: string) => shortDate(`${ymd.slice(0, 10)}T12:00:00`);

const STATUS: Record<CommissionMonth["status"], { label: string; cls: string }> = {
  earning: { label: "Earning", cls: "bg-blue-50 text-blue-700" },
  due: { label: "Due", cls: "bg-amber-50 text-amber-800" },
  paid: { label: "Paid", cls: "bg-emerald-50 text-emerald-700" },
};

export default function PortalCommissions() {
  const [year, setYear] = useState<number | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const balances = useOpenBalances();

  useEffect(() => {
    portalGet<Data>(`/api/portal/commissions${year ? `?year=${year}` : ""}`)
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Couldn't load commissions. Refresh the page to try again."));
  }, [year]);

  const totals = useMemo(() => {
    const months = data?.months ?? [];
    const sum = (list: CommissionMonth[]) => list.reduce((s, m) => s + (m.commission ?? 0), 0);
    return {
      sales: months.reduce((s, m) => s + m.sales, 0),
      earned: sum(months),
      paid: sum(months.filter((m) => m.status === "paid")),
      unpaid: sum(months.filter((m) => m.status !== "paid")),
    };
  }, [data]);

  const owed = [...balances.byCustomer.values()];
  const pastDue = owed.reduce((s, b) => s + b.pastDue, 0);
  const pastDueCount = owed.filter((b) => b.pastDue > 0).length;
  const years = data ? Array.from({ length: Math.min(3, data.thisYear - 2022) }, (_, i) => data.thisYear - i) : [];
  const hasRate = data?.ratePct != null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Commissions</h1>
          <p className="mt-1 text-sm text-gray-500">
            What each month&apos;s shipped orders earned and when it is paid. Estimated from your orders; your statement from FMG is final.
          </p>
        </div>
        {years.length > 1 && (
          <div className="flex items-center gap-1.5">
            <Calendar size={14} className="text-gray-400" />
            {years.map((y) => (
              <button
                key={y}
                onClick={() => {
                  if (y === data?.year) return;
                  setData((d) => (d ? { ...d, months: [], year: y } : d));
                  setError(null);
                  setYear(y);
                  setOpen(null);
                }}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  data?.year === y ? "border-gray-900 bg-gray-900 text-white" : "border-gray-200 bg-white text-gray-600 hover:border-gray-300"
                }`}
              >
                {y}
              </button>
            ))}
          </div>
        )}
      </div>

      {error && <p className="text-xs text-red-600">{error}</p>}

      {data && (
        <div className="rounded-2xl border border-gray-200 bg-white px-5 py-4">
          <div className="flex flex-wrap items-end gap-x-10 gap-y-3">
            <div>
              <div className="text-xs font-medium text-gray-500">Earned in {data.year}</div>
              <div className="text-2xl font-semibold text-gray-900">{hasRate ? usd(totals.earned) : "—"}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-gray-500">Paid</div>
              <div className="text-2xl font-semibold text-gray-900">{hasRate ? usd(totals.paid) : "—"}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-gray-500">Not yet paid</div>
              <div className="text-2xl font-semibold text-gray-900">{hasRate ? usd(totals.unpaid) : "—"}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-gray-500">Commissionable sales</div>
              <div className="text-2xl font-semibold text-gray-900">{usd(totals.sales)}</div>
            </div>
            <div className="ml-auto text-xs text-gray-500">
              {hasRate ? `Your rate: ${data.ratePct}%` : "No commission rate is on file for your agency yet. Ask FMG to add it."}
            </div>
          </div>
        </div>
      )}

      {balances.asOf && pastDue > 0 && (
        <Link
          href={portalHref("/portal/ar")}
          className="block rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm text-gray-700 transition hover:border-gray-300"
        >
          <span className="font-semibold text-red-700">{usd(pastDue)} past due</span> across {pastDueCount} customer
          {pastDueCount === 1 ? "" : "s"} as of {day(balances.asOf)}. Past-due balances can hold up commission.{" "}
          <span className="font-medium underline underline-offset-2">See open balances</span>
        </Link>
      )}

      <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
        <table className="min-w-full text-xs tabular-nums">
          <thead>
            <tr className="border-b border-gray-100 text-left text-xs font-medium text-gray-500">
              <th className="px-4 py-3">Month</th>
              <th className="px-4 py-3 text-right">Orders</th>
              <th className="px-4 py-3 text-right">Commissionable sales</th>
              <th className="px-4 py-3 text-right">Commission</th>
              <th className="px-4 py-3">Paid by</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          {!data ? (
            <TableSkeleton cols={6} />
          ) : (
            <tbody key={data.year} className="portal-filter-in divide-y divide-gray-50">
              {!data.months.length && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-gray-400">
                    No orders shipped in {data.year} yet.
                  </td>
                </tr>
              )}
              {data.months.map((m) => {
                const isOpen = open === m.month;
                return (
                  <Fragment key={m.month}>
                    <tr
                      onClick={() => setOpen(isOpen ? null : m.month)}
                      aria-expanded={isOpen}
                      title="Show the orders in this month"
                      className="cursor-pointer transition hover:bg-gray-50"
                    >
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-2 font-medium text-gray-900">
                          <ChevronDown size={13} className={`text-gray-400 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                          {monthName(m.month)}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right text-gray-700">{m.orders.length}</td>
                      <td className="px-4 py-3 text-right text-gray-700">{cents(m.sales)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-gray-900">{m.commission == null ? "—" : cents(m.commission)}</td>
                      <td className="px-4 py-3 text-gray-600">{day(m.payBy)}</td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[m.status].cls}`}>{STATUS[m.status].label}</span>
                      </td>
                    </tr>
                    {isOpen &&
                      m.orders.map((o, i) => (
                        <tr key={`${o.num}-${i}`} className="bg-gray-50/60 text-gray-600">
                          <td className="py-2 pl-11 pr-4">
                            <span className="font-medium text-gray-800">{o.num ?? "—"}</span>
                            <span className="ml-2 text-gray-400">{day(o.completed)}</span>
                          </td>
                          <td className="px-4 py-2 text-right" colSpan={1}>
                            {o.customerid ? (
                              <Link
                                href={portalHref(`/portal/customers/${encodeURIComponent(o.customerid)}`)}
                                className="underline-offset-2 hover:underline"
                              >
                                {properCase(o.customer)}
                              </Link>
                            ) : (
                              properCase(o.customer)
                            )}
                          </td>
                          <td className="px-4 py-2 text-right">{cents(o.sales)}</td>
                          <td className="px-4 py-2 text-right">
                            {data.ratePct == null ? "—" : cents(Math.round(o.sales * data.ratePct) / 100)}
                          </td>
                          <td colSpan={2} />
                        </tr>
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          )}
          {!!data?.months.length && (
            <tfoot>
              <tr className="border-t border-gray-200 font-semibold text-gray-900">
                <td className="px-4 py-3">{data.year} total</td>
                <td className="px-4 py-3 text-right">{data.months.reduce((s, m) => s + m.orders.length, 0)}</td>
                <td className="px-4 py-3 text-right">{cents(totals.sales)}</td>
                <td className="px-4 py-3 text-right">{hasRate ? cents(totals.earned) : "—"}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-xs text-gray-500">
        An order counts in the month it ships. Commission is on merchandise: shipping and tax are left out, and credits reduce it.
        Each month is paid by the 15th of the next month.
      </p>
    </div>
  );
}
