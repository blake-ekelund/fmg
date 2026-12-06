import * as XLSX from "xlsx";
import { FAIRE_BANK_ACCOUNT, FAIRE_UNDEPOSITED_ACCOUNT, depositSheet, type FaireJournalEntry } from "./faireJournal";
import { FAIRE_FLOW_COLUMNS, faireFlowValue } from "./fairePayouts";

/**
 * A Faire deposit as an .xlsx:
 *  - "Deposit": number, date, memo, then the two QuickBooks steps — the payment
 *    to receive from each customer (into Undeposited Funds), and the deposit
 *    lines that bring it to what Faire sent. *  - "Detail": every customer payment in it (paid day, order, customer, each
 *    payout column, net) with a total row that equals the entry.
 * Amounts are real numbers (2-dp format), so the sheet adds up in Excel.
 */

const MONEY = "#,##0.00";

function setMoney(ws: XLSX.WorkSheet, fromRow: number, toRow: number, cols: number[]) {
  for (let r = fromRow; r <= toRow; r++)
    for (const c of cols) {
      const cell = ws[XLSX.utils.encode_cell({ r, c })];
      if (cell && typeof cell.v === "number") cell.z = MONEY;
    }
}

export function faireJournalWorkbook(je: FaireJournalEntry): XLSX.WorkBook {
  const sheet = depositSheet(je);
  const acct = (a: { number: string | null; name: string }) => (a.number ? `${a.number} ${a.name}` : a.name);
  const head: (string | number)[][] = [
    ["Fragrance Marketing Group — Faire deposit"],
    [],
    ["Deposit", je.number],
    ["Date", je.date],
    ["Memo", je.memo],
    ["Created", `${je.createdAt.slice(0, 10)}${je.createdBy ? ` by ${je.createdBy}` : ""}`],
    ["Paid on", je.payoutDates.join(", ")],
    [],
    [`Step 1 — Receive payments (deposit to ${acct(FAIRE_UNDEPOSITED_ACCOUNT)})`],
    ["Customer", "Invoice (Fishbowl SO)", "Faire order", "Paid", "Payment"],
  ];
  const receipts = sheet.receipts.map((r) => [r.customer, r.invoiceFound ? r.soNums.join(", ") : "Not found in Fishbowl", r.order, r.paidOn, r.amount]);
  const step2: (string | number)[][] = [
    ["Payments received", "", "", "", sheet.received],
    [],
    [`Step 2 — Make the deposit (to ${acct(FAIRE_BANK_ACCOUNT)})`],
    ["From account", "Memo", "", "", "Amount"],
    [acct(FAIRE_UNDEPOSITED_ACCOUNT), `The ${sheet.receipts.length} payment${sheet.receipts.length === 1 ? "" : "s"} received in step 1`, "", "", sheet.received],
    ...sheet.lines.map((l) => [acct(l.account), l.description, "", "", l.amount]),
    ["Deposit total", "", "", "", sheet.deposit],
  ];
  const rows = [...head, ...receipts, ...step2];
  const sheet1 = XLSX.utils.aoa_to_sheet(rows);
  setMoney(sheet1, head.length, rows.length - 1, [4]);
  sheet1["!cols"] = [{ wch: 44 }, { wch: 44 }, { wch: 14 }, { wch: 12 }, { wch: 14 }];

  const detailHead = ["Paid", "Order", "Customer", "Paid at", "Fishbowl SO", "Invoice total", ...FAIRE_FLOW_COLUMNS.map((c) => c.label), "Net payment"];
  const orders = je.payouts.flatMap((p) =>
    p.orders.map((o) => [p.date, o.displayId, o.invoice?.customer ?? o.retailer, o.paidAt, o.invoice?.soNums.join(", ") ?? "", o.invoice ? o.invoice.total : "", ...FAIRE_FLOW_COLUMNS.map((c) => faireFlowValue(o.columns, c.key)), o.net]),
  );
  const sheet2 = XLSX.utils.aoa_to_sheet([
    detailHead,
    ...orders,
    ["Total", "", "", "", "", "", ...FAIRE_FLOW_COLUMNS.map((c) => faireFlowValue(je.columns, c.key)), je.net],
  ]);
  const moneyCols = detailHead.map((_, i) => i).filter((i) => i >= 5);
  setMoney(sheet2, 1, orders.length + 1, moneyCols);
  sheet2["!cols"] = [{ wch: 12 }, { wch: 13 }, { wch: 34 }, { wch: 22 }, { wch: 14 }, ...moneyCols.map(() => ({ wch: 14 }))];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet1, "Deposit");
  XLSX.utils.book_append_sheet(wb, sheet2, "Detail");
  return wb;
}

/** Download the entry's .xlsx in the browser. */
export function downloadFaireJournalXlsx(je: FaireJournalEntry) {
  XLSX.writeFile(faireJournalWorkbook(je), `${je.number}_${je.date}.xlsx`);
}
