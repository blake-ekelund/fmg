/**
 * Faire journal entries: one entry covering one or more Faire customer
 * payments (paid orders, snapshotted grouped by the day Faire paid them), with
 * debit/credit lines against FMG's chart of accounts. Pure — the store saves a
 * snapshot (lib/faireJournalStore.ts), the pages render it, and the .xlsx is
 * built from it (lib/faireJournalXlsx.ts).
 *
 * Account mapping: suggested from the chart on Accounting → Chart of Accounts
 * (accounts that exist in both the current QBD and the proposed QBO chart).
 * Sales and shipping are NOT credited to revenue: Fishbowl already books each
 * Faire order as an invoice under its retailer (Ship → Invoice: A/R vs Gross
 * Sales + the Freight Revenue line ops add), and records no payment for it. So
 * the entry credits Accounts Receivable once per customer payment for the
 * Fishbowl invoice total, with the Fishbowl customer as the line's Name, to
 * clear that invoice. What Faire paid in (sales + shipping reimbursed) rarely
 * differs from the invoice except on freight, so the difference books to
 * Freight Revenue on its own line. Checked against 118 Faire orders 2026-12-06.
 */

import { FAIRE_JE_COLUMNS, FAIRE_JE_LABELS, type FaireJeColumn, type FairePayout, type FairePayoutOrder } from "./fairePayouts";

export type JeAccount = { number: string | null; name: string };

/** Where each payout column books. Positive column = money in. */
export const FAIRE_JE_ACCOUNTS: Record<FaireJeColumn | "net" | "receivable", JeAccount> = {
  /** Undeposited Funds, like every Fishbowl payment — the bank deposit in QuickBooks then clears it. */
  net: { number: "12000", name: "Undeposited Funds" },
  /** Where each customer payment's invoice is cleared (QuickBooks has no number on this account). */
  receivable: { number: null, name: "Accounts Receivable" },
  /** Only used when lines are built without the payments behind them. */
  grossSales: { number: "40000", name: "Gross Sales" },
  brandDiscounts: { number: "41300", name: "Deductions:Discounts - Product" },
  commission: { number: "60030", name: "Commissions:Faire Commissions" },
  processingFees: { number: "65210", name: "Credit Card Fees:Faire Pmnt Process Fee" },
  shippingReimbursed: { number: "40300", name: "Gross Sales:Freight Revenue" },
  shippingSubsidy: { number: "42500", name: "Deductions:Discounts - Faire Shipping" },
  other: { number: null, name: "Faire adjustments — choose an account" },
};

/** "FAIRE-DEP-0001" from the entry's sequence number. */
export const jeNumber = (seq: number) => `FAIRE-DEP-${String(seq).padStart(4, "0")}`;

export const accountLabel = (a: JeAccount) => (a.number ? `${a.number} ${a.name}` : a.name);

export type JeLine = {
  key: FaireJeColumn | "net";
  account: JeAccount;
  description: string;
  /** The QuickBooks customer the line belongs to — set on Accounts Receivable lines. */
  name?: string;
  /** The Faire order number the line pays — set on Accounts Receivable lines. */
  order?: string;
  debit: number;
  credit: number;
};

/**
 * Debit/credit lines for a set of column totals. The deposit is a debit to the
 * bank; each column is a credit when it brought money in (sales, shipping
 * reimbursed) and a debit when it took money out (commission, fees, discounts,
 * subsidy). Zero lines are dropped. Debits always equal credits because the
 * columns sum to the net.
 *
 * With `payments`, sales and shipping reimbursed are replaced by one
 * Accounts Receivable credit per customer payment for its Fishbowl invoice
 * total (Name = the Fishbowl customer), plus one Freight Revenue line for
 * whatever Faire paid in above or below the invoices. A payment with no
 * Fishbowl invoice uses Faire's own sales + shipping, and says so.
 */
export function journalLines(
  columns: Record<FaireJeColumn, number>,
  net: number,
  payments?: Pick<FairePayoutOrder, "retailer" | "displayId" | "columns" | "invoice">[],
): JeLine[] {
  const lines: JeLine[] = [];
  const push = (key: FaireJeColumn | "net", description: string, amount: number, customer?: { name: string; order: string }) => {
    const cents = Math.round(amount * 100);
    if (!cents) return;
    // What Faire paid debits Undeposited Funds; a column that brought money in credits, one that took it out debits.
    const asDebit = key === "net" ? cents > 0 : cents < 0;
    const abs = Math.abs(cents) / 100;
    lines.push({
      key,
      account: customer ? FAIRE_JE_ACCOUNTS.receivable : FAIRE_JE_ACCOUNTS[key],
      description,
      ...(customer ?? {}),
      debit: asDebit ? abs : 0,
      credit: asDebit ? 0 : abs,
    });
  };
  push("net", "Faire payment received", net);
  const perCustomer = !!payments?.length;
  if (payments && perCustomer) {
    // From the entry's own totals, so the lines balance whatever the payments carry.
    const paidIn = Math.round(columns.grossSales * 100) + Math.round(columns.shippingReimbursed * 100);
    let invoiced = 0;
    for (const o of payments) {
      const faire = Math.round(o.columns.grossSales * 100) + Math.round((o.columns.shippingReimbursed ?? 0) * 100);
      const amount = o.invoice ? Math.round(o.invoice.total * 100) : faire;
      invoiced += amount;
      push(
        "grossSales",
        o.invoice
          ? `Faire order ${o.displayId} · SO ${o.invoice.soNums.join(", ")}`
          : `Faire order ${o.displayId} — no Fishbowl invoice found, Faire's sales + shipping used`,
        amount / 100,
        { name: o.invoice?.customer ?? o.retailer, order: o.displayId },
      );
    }
    push("shippingReimbursed", "Faire paid vs invoiced (freight difference)", (paidIn - invoiced) / 100);
  }
  for (const c of FAIRE_JE_COLUMNS) {
    if (perCustomer && (c === "grossSales" || c === "shippingReimbursed")) continue;
    push(c, `Faire ${FAIRE_JE_LABELS[c].toLowerCase().replace(/^faire /, "")}`, columns[c]);
  }
  return lines;
}

/** A saved journal entry (faire_journal_entries), with the payouts it covers snapshotted. */
export type FaireJournalEntry = {
  id: string;
  /** "FAIRE-DEP-0001". */
  number: string;
  /** The entry's date — the latest day a payment in it was paid (YYYY-MM-DD). */
  date: string;
  memo: string;
  createdAt: string;
  createdBy: string | null;
  qboEnteredAt: string | null;
  qboEnteredBy: string | null;
  payoutDates: string[];
  columns: Record<FaireJeColumn, number>;
  net: number;
  lines: JeLine[];
  /** Snapshot of the customer payments (orders), grouped by paid day, at the time the entry was made. */
  payouts: FairePayout[];
};

/** The customer payments (orders) an entry covers, in the order Faire paid them. */
export const entryPayments = (je: Pick<FaireJournalEntry, "payouts">) =>
  [...je.payouts].sort((a, b) => a.date.localeCompare(b.date)).flatMap((p) => p.orders);

/** Totals across the payments (grouped by paid day) → the entry's columns, net, memo, date and lines. */
export function buildJournalEntry(payouts: FairePayout[]): Pick<FaireJournalEntry, "date" | "memo" | "payoutDates" | "columns" | "net" | "lines"> {
  if (!payouts.length) throw new Error("Select at least one payment.");
  const dates = payouts.map((p) => p.date).sort();
  const cents = Object.fromEntries(FAIRE_JE_COLUMNS.map((c) => [c, 0])) as Record<FaireJeColumn, number>;
  let netCents = 0;
  for (const p of payouts) {
    for (const c of FAIRE_JE_COLUMNS) cents[c] += Math.round(p.columns[c] * 100);
    netCents += Math.round(p.net * 100);
  }
  const columns = Object.fromEntries(FAIRE_JE_COLUMNS.map((c) => [c, cents[c] / 100])) as Record<FaireJeColumn, number>;
  const net = netCents / 100;
  const orders = payouts.reduce((s, p) => s + p.orders.length, 0);
  const span = dates.length === 1 ? dates[0] : `${dates[0]} to ${dates[dates.length - 1]}`;
  return {
    date: dates[dates.length - 1],
    memo: `Faire deposit ${span} — ${orders} customer payment${orders === 1 ? "" : "s"}`,
    payoutDates: dates,
    columns,
    net,
    lines: journalLines(columns, net, entryPayments({ payouts })),
  };
}

export const jeTotals = (lines: JeLine[]) => ({
  debit: lines.reduce((s, l) => s + Math.round(l.debit * 100), 0) / 100,
  credit: lines.reduce((s, l) => s + Math.round(l.credit * 100), 0) / 100,
});

/* ───────────────────── Receive payments + deposit ─────────────────────
 * How an entry is keyed into QuickBooks. A debit/credit journal entry can't do
 * the job (it doesn't close the customer's invoice, and QuickBooks Desktop
 * takes only one A/R line per entry), so the entry is presented as the two
 * QuickBooks steps instead:
 *
 *   1. Receive Payment per customer, for the Fishbowl invoice total, into
 *      Undeposited Funds — this closes the invoice.
 *   2. One Make Deposit that takes those payments out of Undeposited Funds,
 *      with a line per Faire cost (negative) and one for the freight
 *      difference, so the deposit equals what Faire actually sent.
 */

/** Where the Faire deposit lands. */
export const FAIRE_BANK_ACCOUNT: JeAccount = { number: "10000", name: "BMO - Checking - 9664" };
/** Where Receive Payment puts the money until the deposit is made. */
export const FAIRE_UNDEPOSITED_ACCOUNT: JeAccount = { number: "12000", name: "Undeposited Funds" };

export type FaireReceipt = {
  /** Faire order number. */
  order: string;
  /** The customer to receive the payment from (Fishbowl's name when the invoice was found). */
  customer: string;
  /** Fishbowl SO numbers = the invoices to apply the payment to. Empty when none was found. */
  soNums: string[];
  paidOn: string;
  /** The payment to receive: the invoice total (or Faire's sales + shipping when no invoice was found). */
  amount: number;
  invoiceFound: boolean;
};

export type FaireDepositLine = {
  key: FaireJeColumn | "freightDifference";
  account: JeAccount;
  description: string;
  /** Signed: negative lines reduce the deposit. */
  amount: number;
};

export type FaireDepositSheet = {
  receipts: FaireReceipt[];
  /** Total of the payments received (what sits in Undeposited Funds). */
  received: number;
  /** The other deposit lines — Faire's costs and the freight difference. */
  lines: FaireDepositLine[];
  /** The deposit total = what Faire sent = the entry's net. */
  deposit: number;
};

/** The two QuickBooks steps for an entry: payments to receive, then the deposit. */
export function depositSheet(je: Pick<FaireJournalEntry, "payouts" | "columns" | "net">): FaireDepositSheet {
  const c = (n: number) => Math.round((n || 0) * 100);
  const receipts: FaireReceipt[] = entryPayments(je).map((o) => ({
    order: o.displayId,
    customer: o.invoice?.customer ?? o.retailer,
    soNums: o.invoice?.soNums ?? [],
    paidOn: o.payoutDate,
    amount: (o.invoice ? c(o.invoice.total) : c(o.columns.grossSales) + c(o.columns.shippingReimbursed)) / 100,
    invoiceFound: !!o.invoice,
  }));
  const received = receipts.reduce((s, r) => s + c(r.amount), 0);
  const lines: FaireDepositLine[] = [];
  const push = (key: FaireDepositLine["key"], account: JeAccount, description: string, cents: number) => {
    if (cents) lines.push({ key, account, description, amount: cents / 100 });
  };
  // What Faire paid in (sales + shipping) above or below the invoices is almost always freight.
  push(
    "freightDifference",
    FAIRE_JE_ACCOUNTS.shippingReimbursed,
    "Faire paid vs invoiced (freight difference)",
    c(je.columns.grossSales) + c(je.columns.shippingReimbursed) - received,
  );
  for (const k of FAIRE_JE_COLUMNS) {
    if (k === "grossSales" || k === "shippingReimbursed") continue;
    push(k, FAIRE_JE_ACCOUNTS[k], `Faire ${FAIRE_JE_LABELS[k].toLowerCase().replace(/^faire /, "")}`, c(je.columns[k]));
  }
  return { receipts, received: received / 100, lines, deposit: (received + lines.reduce((s, l) => s + c(l.amount), 0)) / 100 };
}
