"use client";

import { ListSkeleton } from "@/components/Skeletons";
import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, CheckCircle2, FileSpreadsheet, Loader2, Trash2 } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { FAIRE_BANK_ACCOUNT, FAIRE_UNDEPOSITED_ACCOUNT, depositSheet, entryPayments, type FaireJournalEntry } from "@/lib/faireJournal";
import { FAIRE_FLOW_COLUMNS, faireFlowValue } from "@/lib/fairePayouts";
import { downloadFaireJournalXlsx } from "@/lib/faireJournalXlsx";
import { authHeader, money, shortDate } from "@/components/accounting/amazonSettlementParts";

/* One Faire journal entry — the documentation of what was booked: header,
   debit/credit lines and every customer payment it covers (as
   they were when the entry was made). Downloads as .xlsx; tick it once it's
   in QuickBooks. */

const API = "/api/accounting/faire-journal-entries";

export default function FaireJournalEntryPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [je, setJe] = useState<FaireJournalEntry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"qbo" | "delete" | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${API}?id=${encodeURIComponent(id)}`, { headers: await authHeader(), cache: "no-store" });
      const j = (await res.json()) as { entry?: FaireJournalEntry; error?: string };
      if (!res.ok || !j.entry) throw new Error(j.error ?? "Couldn't load this entry.");
      setJe(j.entry);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load this entry.");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const setInQbo = async (entered: boolean) => {
    setBusy("qbo");
    setError(null);
    try {
      const res = await fetch(API, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ id, entered }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save that.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save that.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!je || !window.confirm(`Delete ${je.number}? Its payments can then go into another entry.${je.qboEnteredAt ? "\n\nIt's marked entered in QBO — delete it there too if it's wrong." : ""}`))
      return;
    setBusy("delete");
    const res = await fetch(`${API}?id=${encodeURIComponent(id)}`, { method: "DELETE", headers: await authHeader() });
    if (!res.ok) {
      setBusy(null);
      return setError("Couldn't delete it. Reload the page and try again.");
    }
    router.push("/accounting/faire-payouts/journal-entries");
  };

  const sheet = je ? depositSheet(je) : null;
  const payments = je ? entryPayments(je) : [];
  const btn =
    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium bg-white ring-1 ring-gray-200 hover:bg-gray-50 disabled:opacity-40 disabled:pointer-events-none";
  const th = "px-2.5 py-1.5 font-semibold whitespace-nowrap";

  return (
    <div className="px-4 md:px-8 py-6 md:py-8 max-w-[1400px] mx-auto space-y-5">
      <PageMeta title={je ? `${je.number} · Faire` : "Faire Deposit"} description="A Faire deposit: the customer payments to receive and the deposit lines." />

      <div className="flex flex-wrap items-center gap-2">
        <Link href="/accounting/faire-payouts/journal-entries" className="mr-auto inline-flex items-center gap-1 text-sm text-gray-600 hover:text-gray-900">
          <ArrowLeft size={14} /> Faire Deposits
        </Link>
        {je && (
          <>
            <button onClick={() => downloadFaireJournalXlsx(je)} className={btn}>
              <FileSpreadsheet size={14} /> Download .xlsx
            </button>
            {je.qboEnteredAt ? (
              <button onClick={() => void setInQbo(false)} disabled={busy !== null} className={`${btn} text-green-700`} title="Click to undo">
                {busy === "qbo" ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Entered in QBO
              </button>
            ) : (
              <button
                onClick={() => void setInQbo(true)}
                disabled={busy !== null}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0b2a4a] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#123a63] disabled:opacity-60"
              >
                {busy === "qbo" ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />} Mark entered in QBO
              </button>
            )}
            <button onClick={() => void remove()} disabled={busy !== null} className={`${btn} hover:text-red-700`}>
              {busy === "delete" ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete
            </button>
          </>
        )}
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      {!je || !sheet ? (
        !error && (
          <ListSkeleton card rows={8} avatar={false} />
        )
      ) : (
        <>
          <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <h2 className="font-mono text-lg font-semibold text-gray-900">{je.number}</h2>
              <span className="text-sm text-gray-600">Date {shortDate(je.date)}</span>
              <span className="text-sm text-gray-600">
                Deposit <span className="font-medium text-gray-900">${money(je.net)}</span>
              </span>
            </div>
            <div className="text-sm text-gray-700">{je.memo}</div>
            <div className="text-xs text-gray-500">
              Created {shortDate(je.createdAt.slice(0, 10))}
              {je.createdBy ? ` by ${je.createdBy}` : ""} ·{" "}
              {je.qboEnteredAt
                ? `Entered in QBO by ${je.qboEnteredBy ?? "someone"} on ${shortDate(je.qboEnteredAt.slice(0, 10))}`
                : "Not entered in QBO yet"}
            </div>
          </div>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-gray-900">Step 1 — Receive payments</h3>
            <p className="text-xs text-gray-600">
              In QuickBooks, receive a payment from each customer for the amount shown, apply it to the invoice, and deposit it to{" "}
              <span className="font-medium text-gray-900">
                {FAIRE_UNDEPOSITED_ACCOUNT.number} {FAIRE_UNDEPOSITED_ACCOUNT.name}
              </span>
              .
            </p>
            <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="bg-[#0b2a4a] text-white text-xs">
                    <th className={`${th} text-left`}>Customer</th>
                    <th className={`${th} text-left`}>Invoice (Fishbowl SO)</th>
                    <th className={`${th} text-left`}>Faire order</th>
                    <th className={`${th} text-left`}>Paid</th>
                    <th className={`${th} text-right`}>Payment</th>
                  </tr>
                </thead>
                <tbody>
                  {sheet.receipts.map((r, i) => (
                    <tr key={r.order} className={`border-t border-gray-100 ${i % 2 ? "bg-gray-50/60" : ""}`}>
                      <td className="px-2.5 py-1.5 text-gray-900">{r.customer}</td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap">
                        {r.invoiceFound ? r.soNums.join(", ") : <span className="font-medium text-amber-700">Not found in Fishbowl</span>}
                      </td>
                      <td className="px-2.5 py-1.5 font-mono text-xs whitespace-nowrap text-gray-600">{r.order}</td>
                      <td className="px-2.5 py-1.5 whitespace-nowrap text-gray-600">{shortDate(r.paidOn)}</td>
                      <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{money(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-gray-300">
                  <tr className="bg-gray-50 font-semibold text-gray-900">
                    <td className="px-2.5 py-1.5" colSpan={4}>
                      Payments received — in Undeposited Funds
                    </td>
                    <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{money(sheet.received)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {sheet.receipts.some((r) => !r.invoiceFound) && (
              <p className="inline-flex items-start gap-1.5 text-xs text-amber-800">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                No Fishbowl order carries that Faire order number yet, so there is no invoice to apply the payment to and the amount is
                Faire&apos;s sales plus shipping. Once the order is in Fishbowl, delete this deposit and create it again.
              </p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-gray-900">Step 2 — Make the deposit</h3>
            <p className="text-xs text-gray-600">
              Deposit those payments to{" "}
              <span className="font-medium text-gray-900">
                {FAIRE_BANK_ACCOUNT.number} {FAIRE_BANK_ACCOUNT.name}
              </span>{" "}
              and add the lines below, so the deposit equals what Faire sent.
            </p>
            <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white max-w-3xl">
              <table className="w-full text-sm tabular-nums">
                <thead>
                  <tr className="bg-[#0b2a4a] text-white text-xs">
                    <th className={`${th} text-left`}>From account</th>
                    <th className={`${th} text-left`}>Memo</th>
                    <th className={`${th} text-right`}>Amount</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-gray-100">
                    <td className="px-2.5 py-1.5">
                      <span className="mr-2 font-mono text-xs text-gray-500">{FAIRE_UNDEPOSITED_ACCOUNT.number}</span>
                      <span className="text-gray-900">{FAIRE_UNDEPOSITED_ACCOUNT.name}</span>
                    </td>
                    <td className="px-2.5 py-1.5 text-gray-600">
                      The {sheet.receipts.length} payment{sheet.receipts.length === 1 ? "" : "s"} received in step 1
                    </td>
                    <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{money(sheet.received)}</td>
                  </tr>
                  {sheet.lines.map((l) => (
                    <tr key={l.key} className="border-t border-gray-100">
                      <td className="px-2.5 py-1.5">
                        {l.account.number && <span className="mr-2 font-mono text-xs text-gray-500">{l.account.number}</span>}
                        <span className={l.key === "other" ? "font-medium text-amber-700" : "text-gray-900"}>{l.account.name}</span>
                      </td>
                      <td className="px-2.5 py-1.5 text-gray-600">{l.description}</td>
                      <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{money(l.amount)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-gray-300">
                  <tr className="bg-yellow-100 font-semibold text-gray-900">
                    <td className="px-2.5 py-1.5" colSpan={2}>
                      Deposit total {Math.abs(sheet.deposit - je.net) < 0.005 ? "— matches what Faire sent" : `— Faire sent ${money(je.net)}`}
                    </td>
                    <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{money(sheet.deposit)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {sheet.lines.some((l) => l.key === "other") && (
              <p className="inline-flex items-start gap-1.5 text-xs text-amber-800">
                <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                Faire paid differently from its itemised costs on some orders (adjustments it doesn&apos;t break out) — choose the account for
                that line when you enter it.
              </p>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold text-gray-900">
              Detail — {payments.length} customer payment{payments.length === 1 ? "" : "s"}
            </h3>
            <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
              <table className="w-full text-xs tabular-nums">
                <thead>
                  <tr className="bg-[#0b2a4a] text-white">
                    <th className={`${th} text-left`}>Paid</th>
                    <th className={`${th} text-left`}>Order</th>
                    <th className={`${th} text-left`}>Customer</th>
                    <th className={`${th} text-left`}>Fishbowl SO</th>
                    <th className={`${th} text-right`}>Invoice</th>
                    {FAIRE_FLOW_COLUMNS.map((c) => (
                      <th key={c.key} className={`${th} text-right ${c.key === "received" ? "border-l border-white/20" : ""}`}>
                        {c.label}
                      </th>
                    ))}
                    <th className={`${th} text-right`}>Net</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((o, i) => (
                      <tr key={o.displayId} className={`border-t border-gray-100 ${i % 2 ? "bg-gray-50/60" : ""}`}>
                        <td className="px-2.5 py-1 whitespace-nowrap">{shortDate(o.payoutDate)}</td>
                        <td className="px-2.5 py-1 font-mono whitespace-nowrap">
                          <Link href={`/accounting/faire-payouts/${encodeURIComponent(o.displayId)}`} className="text-[#0b2a4a] hover:underline">
                            {o.displayId}
                          </Link>
                        </td>
                        <td className="px-2.5 py-1 text-gray-700">{o.invoice?.customer ?? o.retailer}</td>
                        <td className="px-2.5 py-1 whitespace-nowrap text-gray-700">
                          {o.invoice ? o.invoice.soNums.join(", ") : o.invoice === null ? <span className="text-amber-700">Not found</span> : ""}
                        </td>
                        <td className="px-2.5 py-1 text-right whitespace-nowrap">{o.invoice ? money(o.invoice.total) : ""}</td>
                        {FAIRE_FLOW_COLUMNS.map((c) => {
                          const v = faireFlowValue(o.columns, c.key);
                          const sub = c.key === "received";
                          return (
                            <td
                              key={c.key}
                              className={`px-2.5 py-1 text-right whitespace-nowrap ${sub ? "border-l border-gray-200 bg-gray-50/60 font-medium text-gray-900" : ""}`}
                            >
                              {v === 0 && !sub ? <span className="text-gray-300">–</span> : money(v)}
                            </td>
                          );
                        })}
                        <td className="px-2.5 py-1 text-right whitespace-nowrap font-semibold">{money(o.net)}</td>
                      </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-gray-300">
                  <tr className="bg-yellow-100 font-semibold text-gray-900">
                    <td className="px-2.5 py-1.5" colSpan={5}>
                      Total
                    </td>
                    {FAIRE_FLOW_COLUMNS.map((c) => (
                      <td key={c.key} className={`px-2.5 py-1.5 text-right whitespace-nowrap ${c.key === "received" ? "border-l border-gray-300" : ""}`}>
                        {money(faireFlowValue(je.columns, c.key))}
                      </td>
                    ))}
                    <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{money(je.net)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
