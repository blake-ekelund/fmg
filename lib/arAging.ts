/**
 * A/R aging — what each customer owes, by how old the balance is.
 *
 * The source is QuickBooks' "A/R Aging Summary" report, exported to Excel: one
 * line per customer with Current / 1 - 30 / 31 - 60 / 61 - 90 / > 90 / TOTAL
 * columns and a TOTAL line at the foot. Fishbowl can't supply this: it only
 * records card payments, so checks and ACH (most wholesale money) are known
 * only to QuickBooks.
 *
 * This file is shared by the browser (reads the upload) and the server.
 */

export type ArBuckets = {
  current: number;
  d1_30: number;
  d31_60: number;
  d61_90: number;
  d90_plus: number;
  total: number;
};

export type ArParsedRow = ArBuckets & { name: string };

/** A customer's line as the pages show it. */
export type ArRow = ArBuckets & {
  name: string;
  /** The FMG customer it was matched to by name; null when no match. */
  customerid: string | null;
  /** That customer's rep agency code, when it has one. */
  agency: string | null;
};

export type ArUpload = {
  id: string;
  asOf: string;
  fileName: string | null;
  uploadedAt: string;
  uploadedBy: string | null;
};

export const AR_BUCKETS: { key: keyof ArBuckets; label: string }[] = [
  { key: "current", label: "Current" },
  { key: "d1_30", label: "1–30" },
  { key: "d31_60", label: "31–60" },
  { key: "d61_90", label: "61–90" },
  { key: "d90_plus", label: "Over 90" },
  { key: "total", label: "Total" },
];

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Everything past its due date: every column except Current. */
export const pastDue = (r: ArBuckets) => r2(r.d1_30 + r.d31_60 + r.d61_90 + r.d90_plus);

export function sumBuckets(rows: ArBuckets[]): ArBuckets {
  const t: ArBuckets = { current: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90_plus: 0, total: 0 };
  for (const r of rows) for (const { key } of AR_BUCKETS) t[key] += r[key];
  for (const { key } of AR_BUCKETS) t[key] = r2(t[key]);
  return t;
}

/** Key for matching a QuickBooks customer name to an FMG customer name:
 *  case, punctuation and a stray "THE" don't count ("BRICK ALLEY, THE"). */
export function arNameKey(name: string): string {
  return name
    .toUpperCase()
    .replace(/&/g, " AND ")
    .replace(/['’`]/g, "")
    .replace(/[^A-Z0-9 ]/g, " ")
    .replace(/\bTHE\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const HEADER: Record<string, keyof ArBuckets> = {
  CURRENT: "current",
  "1-30": "d1_30",
  "31-60": "d31_60",
  "61-90": "d61_90",
  ">90": "d90_plus",
  TOTAL: "total",
};

const num = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  if (v == null) return 0;
  const s = String(v).replace(/[$,\s]/g, "");
  const neg = /^\(.*\)$/.test(s);
  const n = Number(s.replace(/[()]/g, ""));
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
};

/**
 * Read the report's cells (rows of raw cell values, as a spreadsheet library
 * hands them over). Columns are found by their headings, so blank spacer
 * columns and a different column order don't matter.
 *
 * `reportTotal` is the report's own TOTAL line, for checking nothing was lost.
 */
export function parseArAging(cells: unknown[][]): { rows: ArParsedRow[]; reportTotal: number | null } {
  let headerAt = -1;
  let cols: Partial<Record<keyof ArBuckets, number>> = {};
  for (let i = 0; i < Math.min(cells.length, 25); i++) {
    const found: Partial<Record<keyof ArBuckets, number>> = {};
    (cells[i] ?? []).forEach((c, j) => {
      const key = HEADER[String(c ?? "").toUpperCase().replace(/\s+/g, "")];
      if (key && found[key] === undefined) found[key] = j;
    });
    if (found.current !== undefined && found.total !== undefined) {
      headerAt = i;
      cols = found;
      break;
    }
  }
  if (headerAt < 0) {
    throw new Error(
      "This doesn't look like the A/R Aging Summary. In QuickBooks open Reports → Customers & Receivables → A/R Aging Summary, export it to Excel, and upload that file.",
    );
  }
  const firstNumberCol = Math.min(...(Object.values(cols) as number[]));
  const rows: ArParsedRow[] = [];
  let reportTotal: number | null = null;
  for (let i = headerAt + 1; i < cells.length; i++) {
    const row = cells[i] ?? [];
    const name = row
      .slice(0, firstNumberCol)
      .map((c) => (typeof c === "string" ? c.trim() : ""))
      .filter(Boolean)
      .join(" ");
    if (!name) continue;
    const b: ArBuckets = {
      current: r2(num(row[cols.current ?? -1])),
      d1_30: r2(num(row[cols.d1_30 ?? -1])),
      d31_60: r2(num(row[cols.d31_60 ?? -1])),
      d61_90: r2(num(row[cols.d61_90 ?? -1])),
      d90_plus: r2(num(row[cols.d90_plus ?? -1])),
      total: r2(num(row[cols.total ?? -1])),
    };
    if (name.toUpperCase() === "TOTAL") {
      reportTotal = b.total;
      continue;
    }
    rows.push({ name, ...b });
  }
  if (!rows.length) throw new Error("The report has no customer lines. Check the file and try again.");
  return { rows, reportTotal };
}
