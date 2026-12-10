"use client";

import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { TableSkeleton } from "@/components/Skeletons";
import { portalGet, portalHref, usd, shortDate } from "@/components/portal/api";
import { Calendar, ChevronDown } from "@/components/portal/icons";
import { useOpenBalances } from "@/components/portal/useOpenBalances";
import { properCase } from "@/lib/textCase";
import type { CommissionMonth, CommissionStatement } from "@/lib/commissions";

/* The agency's commission earned, month by month, by the same rules as the
   monthly commission statement (lib/commissions.ts). It shows what was
   earned, not what has been paid: commission on an invoice is released once
   the customer pays it, and that is tracked on the statement itself. */

type Data = CommissionStatement & { thisYear: number };

const cents = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const monthName = (ym: string) =>
  new Date(`${ym}-15T12:00:00`).toLocaleDateString("en-US", { month: "long", year: "numeric" });
const day = (ymd: string) => shortDate(`${ymd.slice(0, 10)}T12:00:00`);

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
    const sum = (list: CommissionMonth[]) => list.reduce((s, m) => s + m.commission, 0);
    return {
      sales: months.reduce((s, m) => s + m.netSales, 0),
      earned: sum(months),
      orders: months.reduce((s, m) => s + m.orders.length, 0),
    };
  }, [data]);

  const owed = [...balances.byCustomer.values()];
  const pastDue = owed.reduce((s, b) => s + b.pastDue, 0);
  const pastDueCount = owed.filter((b) => b.pastDue > 0).length;
  const years = data ? Array.from({ length: Math.min(3, data.thisYear - 2022) }, (_, i) => data.thisYear - i) : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">Commissions</h1>
          <p className="mt-1 text-sm text-gray-500">
            What each month&apos;s shipped orders earned. Commission on an invoice is paid once the customer has paid it; your statement from FMG shows what was paid and what is being held.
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
              <div className="text-2xl font-semibold text-gray-900">{usd(totals.earned)}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-gray-500">Net sales</div>
              <div className="text-2xl font-semibold text-gray-900">{usd(totals.sales)}</div>
            </div>
            <div>
              <div className="text-xs font-medium text-gray-500">Orders</div>
              <div className="text-2xl font-semibold text-gray-900">{totals.orders.toLocaleString()}</div>
            </div>
            <div className="ml-auto text-xs text-gray-500">Your rate: {data.ratePct}%</div>
          </div>
        </div>
      )}

      {balances.asOf && pastDue > 0 && (
        <Link
          href={portalHref("/portal/ar")}
          className="block rounded-2xl border border-gray-200 bg-white px-5 py-3 text-sm text-gray-700 transition hover:border-gray-300"
        >
          <span className="font-semibold text-red-700">{usd(pastDue)} past due</span> across {pastDueCount} customer
          {pastDueCount === 1 ? "" : "s"} as of {day(balances.asOf)}. Commission on an unpaid invoice is held until the customer pays.{" "}
          <span className="font-medium underline underline-offset-2">See open balances</span>
        </Link>
      )}

      <div className="overflow-x-auto rounded-2xl border border-gray-200 bg-white">
        <table className="min-w-full text-xs tabular-nums">
          <thead>
            <tr className="border-b border-gray-100 text-left text-xs font-medium text-gray-500">
              <th className="px-4 py-3">Month</th>
              <th className="px-4 py-3 text-right">Orders</th>
              <th className="px-4 py-3 text-right">Net sales</th>
              <th className="px-4 py-3 text-right">Commission</th>
              <th className="px-4 py-3">Statement by</th>
            </tr>
          </thead>
          {!data ? (
            <TableSkeleton cols={5} />
          ) : (
            <tbody key={data.year} className="portal-filter-in divide-y divide-gray-50">
              {!data.months.length && (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-gray-400">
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
                      <td className="px-4 py-3 text-right text-gray-700">{cents(m.netSales)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-gray-900">{cents(m.commission)}</td>
                      <td className="px-4 py-3 text-gray-600">
                        {day(m.statementBy)}
                        {m.open && <span className="ml-2 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">Month in progress</span>}
                      </td>
                    </tr>
                    {isOpen &&
                      m.orders.map((o, i) => (
                        <tr key={`${o.num}-${i}`} className="bg-gray-50/60 text-gray-600">
                          <td className="py-2 pl-11 pr-4">
                            <span className="font-medium text-gray-800">{o.num ?? "—"}</span>
                            <span className="ml-2 text-gray-400">{day(o.completed)}</span>
                            {o.po && <span className="ml-2 text-gray-400">PO {o.po}</span>}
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
                          <td className="px-4 py-2 text-right">{cents(o.netSales)}</td>
                          <td className="px-4 py-2 text-right">{cents(Math.round(o.netSales * data.ratePct) / 100)}</td>
                          <td />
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
                <td className="px-4 py-3 text-right">{totals.orders}</td>
                <td className="px-4 py-3 text-right">{cents(totals.sales)}</td>
                <td className="px-4 py-3 text-right">{cents(totals.earned)}</td>
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="text-xs text-gray-500">
        An order counts in the month it ships, for the agency it was written under. Net sales is the products sold less any
        discounts; shipping and tax are not included. Each month&apos;s statement goes out by the 15th of the next month.
      </p>
    </div>
  );
}
