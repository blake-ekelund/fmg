import * as XLSX from "xlsx";
import type { VarianceFlag, VarianceRow, VarianceSummary } from "./inventoryVariance";

/**
 * The Fishbowl-vs-Point B variance report as an .xlsx — the download on the
 * Inventory page that replaced the old Variance Report page.
 *
 *  - "Summary":     when it was run, how old the Fishbowl snapshot is, and the
 *                   totals (compared, agree, differ, total gap, each side's sum).
 *  - "Differences": every comparable part whose counts differ, biggest gap first.
 *  - "Needs a look": parts the two systems can't be compared on — in only one
 *                   system, counted in different units, or with stock on hold.
 *  - "All parts":   everything, same columns.
 *
 * Variance = Point B physical − Fishbowl on hand, so + means Point B holds more
 * than Fishbowl thinks. Quantities are real numbers, so the sheets sort, filter
 * and add up in Excel.
 */

export type VarianceReportData = {
  snapshotAt: string;
  snapshotAgeHours: number;
  summary: VarianceSummary;
  rows: VarianceRow[];
};

const FLAG_LABEL: Record<VarianceFlag, string> = {
  "missing-in-synapse": "Not at Point B",
  "missing-in-fishbowl": "Not in Fishbowl",
  "mixed-uom": "Mixed units at Point B",
  "uom-mismatch": "Counted in different units",
  "held-stock": "Stock on hold at Point B",
};

const COLUMNS: { head: string; width: number; value: (r: VarianceRow) => string | number }[] = [
  { head: "Part", width: 16, value: (r) => r.part },
  { head: "Description", width: 44, value: (r) => r.description },
  { head: "Fishbowl on hand", width: 16, value: (r) => r.fishbowl ?? "" },
  { head: "Point B physical", width: 16, value: (r) => r.synapse ?? "" },
  { head: "Variance", width: 11, value: (r) => r.variance ?? "" },
  { head: "Variance %", width: 11, value: (r) => (r.variancePct === null ? "" : Number(r.variancePct.toFixed(1))) },
  { head: "PB available", width: 13, value: (r) => r.synapseAvailable ?? "" },
  { head: "PB held", width: 10, value: (r) => r.synapseHeld ?? "" },
  { head: "PB committed", width: 13, value: (r) => r.synapseCommitted ?? "" },
  { head: "PB picked", width: 10, value: (r) => r.synapsePicked ?? "" },
  { head: "Fishbowl unit", width: 13, value: (r) => r.fishbowlUom ?? "" },
  { head: "Point B unit", width: 12, value: (r) => r.synapseUom ?? "" },
  { head: "Notes", width: 40, value: (r) => [...r.flags.map((f) => FLAG_LABEL[f]), r.note ?? ""].filter(Boolean).join("; ") },
];

function rowsSheet(rows: VarianceRow[]): XLSX.WorkSheet {
  const ws = XLSX.utils.aoa_to_sheet([COLUMNS.map((c) => c.head), ...rows.map((r) => COLUMNS.map((c) => c.value(r)))]);
  ws["!cols"] = COLUMNS.map((c) => ({ wch: c.width }));
  // Filter arrows on the header row.
  if (rows.length > 0) {
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: COLUMNS.length - 1 } }) };
  }
  return ws;
}

const byGap = (a: VarianceRow, b: VarianceRow) => b.magnitude - a.magnitude || a.part.localeCompare(b.part);

export function varianceWorkbook(data: VarianceReportData, generatedAt = new Date()): XLSX.WorkBook {
  const live = data.rows.filter((r) => !r.archived);
  const differences = live.filter((r) => r.variance !== null && r.variance !== 0).sort(byGap);
  const needsLook = live.filter((r) => r.flags.length > 0).sort((a, b) => a.part.localeCompare(b.part));
  const all = [...live].sort((a, b) => a.part.localeCompare(b.part));

  const s = data.summary;
  const stamp = (d: Date) =>
    d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" }) + " Central";
  const summary = XLSX.utils.aoa_to_sheet([
    ["Inventory variance report — Fishbowl vs Point B"],
    [],
    ["Run", stamp(generatedAt)],
    ["Point B count", "Live at the time of the run"],
    ["Fishbowl snapshot", `${stamp(new Date(data.snapshotAt))} (${data.snapshotAgeHours} hours old)`],
    [],
    ["Parts compared (in both systems, same unit)", s.compared],
    ["Agree exactly", s.inAgreement],
    ["Differ", s.differing],
    ["Total gap (units, ignoring direction)", s.totalAbsVariance],
    ["Fishbowl total on hand", s.fishbowlTotal],
    ["Point B total physical", s.synapseTotal],
    [],
    ["Not at Point B", s.missingInSynapse],
    ["Not in Fishbowl", s.missingInFishbowl],
    ["Counted in different units (not compared)", s.uomMismatch],
    [],
    ["How to read it"],
    ["Variance = Point B physical minus Fishbowl on hand. A positive number means Point B holds more than Fishbowl thinks; negative means less."],
    ["Point B is the warehouse, so its count is the one to trust. Fix the count in Fishbowl, then download again after the next Fishbowl snapshot."],
    ["PB available = physical minus held, committed and picked. The Inventory forecast runs on PB available."],
  ]);
  summary["!cols"] = [{ wch: 44 }, { wch: 44 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, summary, "Summary");
  XLSX.utils.book_append_sheet(wb, rowsSheet(differences), "Differences");
  XLSX.utils.book_append_sheet(wb, rowsSheet(needsLook), "Needs a look");
  XLSX.utils.book_append_sheet(wb, rowsSheet(all), "All parts");
  return wb;
}

export function varianceFileName(generatedAt = new Date()): string {
  const d = generatedAt;
  const ymd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `inventory-variance-${ymd}.xlsx`;
}
