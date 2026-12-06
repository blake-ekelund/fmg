"use client";

import { ListSkeleton } from "@/components/Skeletons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2, Download, Loader2 } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { FAIRE_JE_LABELS, paymentsCsvRows, payoutBySku, type FaireJeColumn, type FairePayment } from "@/lib/fairePayouts";
import { authHeader, downloadFile, money, shortDate } from "@/components/accounting/amazonSettlementParts";

/* One Faire customer payment (one paid order): what Faire paid in, the costs
   it took out, the net, and what sold by SKU. Tick "Entered in QBO" once it's
   in QuickBooks. */

const API = "/api/accounting/faire-payouts";
const LIST = "/accounting/faire-payouts";

export default function FairePaymentPage() {
  const { order } = useParams<{ order: string }>();
  const router = useRouter();
  const [p, setP] = useState<FairePayment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Old links pointed at a whole day (/2026-11-10); those pages are gone.
  const oldDayLink = /^\d{4}-\d{2}-\d{2}$/.test(order);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}?order=${encodeURIComponent(order)}`, { headers: await authHeader(), cache: "no-store" });
      const j = (await res.json()) as { payment?: FairePayment; error?: string };
      if (!res.ok || !j.payment) throw new Error(j.error ?? "Couldn't load this payment. Go back to Faire Payouts and open it again.");
      setP(j.payment);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load this payment. Go back to Faire Payouts and open it again.");
    }
  }, [order]);

  useEffect(() => {
    if (oldDayLink) router.replace(LIST);
    else void load();
  }, [load, oldDayLink, router]);

  const setInQbo = async (entered: boolean) => {
    if (!p) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(API, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ orders: [p.displayId], entered }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save that. Try again.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const skus = useMemo(() => (p ? payoutBySku({ orders: [p] }) : []), [p]);

  // Read as a payment: what Faire pays in (sales + the shipping it reimburses),
  // less the costs it nets out, equals what it paid for this order.
  const incomeRows: FaireJeColumn[] = ["grossSales", "shippingReimbursed"];
  const costRows: FaireJeColumn[] = ["brandDiscounts", "commission", "processingFees", "shippingSubsidy", "other"];
  const incomeTotal = p ? incomeRows.reduce((s, c) => s + p.columns[c], 0) : 0;
  const costTotal = p ? costRows.reduce((s, c) => s + p.columns[c], 0) : 0;

  const btn =
    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium bg-white ring-1 ring-gray-200 hover:bg-gray-50 disabled:opacity-40 disabled:pointer-events-none";
  const th = "px-2.5 py-1.5 font-semibold whitespace-nowrap";

  return (
    <div className="px-4 md:px-8 py-6 md:py-8 max-w-[1400px] mx-auto space-y-5">
      <PageMeta
        title={p ? `Faire Payment · ${p.retailer}` : "Faire Payment"}
        description="One Faire customer payment: what Faire paid for the order, the costs it took out, and what sold."
      />

      <div className="flex flex-wrap items-center gap-2">
        <Link href={LIST} className="mr-auto inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
          <ArrowLeft size={14} /> Faire Payouts
        </Link>
        {p && (
          <>
            <button onClick={() => downloadFile(`faire-payment-${p.displayId}.csv`, paymentsCsvRows([p]))} className={btn}>
              <Download size={14} /> Payment
            </button>
            {p.qboEnteredAt ? (
              <button onClick={() => void setInQbo(false)} disabled={saving} className={`${btn} text-green-700`} title="Click to undo">
                {saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Entered in QBO
              </button>
            ) : (
              <button
                onClick={() => void setInQbo(true)}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b2a4a] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#123a63] disabled:opacity-60"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Mark entered in QBO
              </button>
            )}
          </>
        )}
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {!p ? (
        !error && <ListSkeleton card rows={8} avatar={false} />
      ) : (
        <>
          <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <h2 className="text-lg font-semibold text-gray-900">{p.retailer}</h2>
              <span className="text-sm text-gray-600">
                Order <span className="font-mono text-gray-900">{p.displayId}</span>
              </span>
              <span className="text-sm text-gray-600">Paid {shortDate(p.payoutDate)}</span>
              <span className="text-sm text-gray-600">
                Net payment <span className="font-medium text-gray-900">${money(p.net)}</span>
              </span>
              <span className="text-sm text-gray-600">{p.units.toLocaleString()} units</span>
            </div>
            <div className="text-xs text-gray-500">
              {p.qboEnteredAt
                ? `Entered in QBO by ${p.qboEnteredBy ?? "someone"} on ${shortDate(p.qboEnteredAt.slice(0, 10))}`
                : "Not entered in QBO yet"}
              {p.journalEntry && (
                <>
                  {" · "}In journal entry{" "}
                  <Link href={`${LIST}/journal-entries/${p.journalEntry.id}`} className="font-mono text-[#0b2a4a] hover:underline">
                    {p.journalEntry.number}
                  </Link>
                </>
              )}
              {" · "}Faire pays each order on its own; several can land in the bank as one deposit on the same day.
            </div>
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-gray-900">Payment</h3>
            <div className="overflow-hidden rounded-lg border border-gray-300 bg-white max-w-md">
              <table className="w-full text-sm tabular-nums">
                <tbody>
                  {incomeRows.map((c) => (
                    <tr key={c} className="border-b border-gray-100">
                      <td className="px-3 py-1.5 text-gray-700">{FAIRE_JE_LABELS[c]}</td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap text-gray-900">{money(p.columns[c])}</td>
                    </tr>
                  ))}
                  <tr className="border-b border-gray-200 bg-gray-50 font-medium text-gray-900">
                    <td className="px-3 py-1.5">Total received</td>
                    <td className="px-3 py-1.5 text-right whitespace-nowrap">{money(incomeTotal)}</td>
                  </tr>
                  <tr>
                    <td colSpan={2} className="px-3 pt-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400">
                      Faire costs
                    </td>
                  </tr>
                  {costRows.map((c) => (
                    <tr key={c} className="border-b border-gray-100">
                      <td className="px-3 py-1.5 text-gray-700">{FAIRE_JE_LABELS[c]}</td>
                      <td className="px-3 py-1.5 text-right whitespace-nowrap text-gray-900">{money(p.columns[c])}</td>
                    </tr>
                  ))}
                  <tr className="border-b border-gray-200 bg-gray-50 font-medium text-gray-900">
                    <td className="px-3 py-1.5">Total costs</td>
                    <td className="px-3 py-1.5 text-right whitespace-nowrap">{money(costTotal)}</td>
                  </tr>
                  <tr className="bg-yellow-100 font-semibold text-gray-900">
                    <td className="px-3 py-2">Net payment</td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">{money(p.net)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {(Math.abs(p.columns.other) >= 0.005 || p.damagedReported > 0) && (
              <p className="inline-flex items-start gap-1.5 text-xs text-amber-800">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                <span>
                  {Math.abs(p.columns.other) >= 0.005 &&
                    `Other ${money(p.columns.other)} is what Faire paid differently from the itemised costs (adjustments Faire doesn't break out). `}
                  {p.damagedReported > 0 &&
                    `Faire reported $${money(p.damagedReported)} of damaged/missing items — shown for information; it isn't deducted from this payment.`}
                </span>
              </p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-gray-900">Products sold</h3>
            <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
              <table className="w-full text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#0b2a4a] text-white">
                    <th className={`${th} text-left`}>SKU</th>
                    <th className={`${th} text-left`}>Product</th>
                    <th className={`${th} text-right`}>Qty</th>
                    <th className={`${th} text-right`}>Sales</th>
                  </tr>
                </thead>
                <tbody>
                  {skus.map((r, i) => (
                    <tr key={`${r.sku}-${r.tester}`} className={`border-t border-gray-100 ${i % 2 ? "bg-gray-50/60" : ""}`}>
                      <td className="px-2.5 py-1 font-medium whitespace-nowrap">{r.sku || "—"}</td>
                      <td className="px-2.5 py-1 text-gray-700">
                        {r.product}
                        {r.tester && <span className="ml-1.5 rounded bg-gray-100 px-1 text-[10px] text-gray-600">tester</span>}
                      </td>
                      <td className="px-2.5 py-1 text-right">{r.quantity}</td>
                      <td className="px-2.5 py-1 text-right">{money(r.sales)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
