/**
 * Amazon settlement report (the tab-separated "Flat File V2" from Seller
 * Central → Payments → Reports Repository) → the one-row journal entry the
 * books take per settlement period.
 *
 * Every line is bucketed into exactly one column and anything we don't
 * recognise falls into "Other", so the columns always add up to the deposit
 * Amazon actually made. `reconciles` is the guard on that.
 *
 * Column rules were reverse-engineered from the bookkeeping sheet:
 *   - Promo Rebates is only the *shipping* promotions; item-price promotions
 *     ride in Other.
 *   - FBA Fees is inbound transportation plus the FBAFees rows (storage,
 *     removal, placement). The sheet dropped the FBAFees rows from every
 *     column, so its columns came up short of its own total.
 *   - Refunded Sales is every Refund line (principal, tax, and the fee
 *     give-backs), net.
 *   - Tax collected and the matching marketplace-facilitator withholding net
 *     to zero and land in Other.
 */

export const JE_COLUMNS = [
  "sales",
  "shipping",
  "amazonFees",
  "advertising",
  "promoRebates",
  "fbaFees",
  "refundedSales",
  "other",
] as const;

export type JeColumn = (typeof JE_COLUMNS)[number];

export const JE_COLUMN_LABELS: Record<JeColumn, string> = {
  sales: "Sales",
  shipping: "Shipping",
  amazonFees: "Amazon Fees",
  advertising: "Cost of Advertising",
  promoRebates: "Promo Rebates",
  fbaFees: "FBA Fees",
  refundedSales: "Refunded Sales",
  other: "Other",
};

/** One distinct (SKU, transaction type, amount type, description) and what it summed to. */
export type SettlementLineGroup = {
  column: JeColumn;
  /** The line's SKU; "" for settlement-level lines (advertising, storage, inbound…).
   *  Absent on entries saved before SKUs were kept — re-upload to get them. */
  sku?: string;
  transactionType: string;
  amountType: string;
  amountDescription: string;
  count: number;
  /** In cents, to keep the sums exact. */
  cents: number;
  /** Units sold — only on Order › ItemPrice › Principal groups (every line of an
   *  order item repeats its quantity, so only one line type can count it). */
  units?: number;
};

const isUnitLine = (tt: string, at: string, ad: string) =>
  tt.toLowerCase() === "order" && at.toLowerCase() === "itemprice" && ad.toLowerCase() === "principal";

export type SettlementJournalEntry = {
  settlementId: string;
  /** YYYY-MM-DD */
  startDate: string;
  endDate: string;
  depositDate: string;
  currency: string;
  /** "09/24/2026 to 10/08/2026" */
  label: string;
  columns: Record<JeColumn, number>;
  /** Sum of the columns. */
  total: number;
  /** The total-amount Amazon printed on the report (what hit the bank). */
  reportedTotal: number | null;
  reconciles: boolean;
  groups: SettlementLineGroup[];
  lineCount: number;
};

/** A journal entry as stored in amazon_settlements (id null = not saved). */
export type SavedSettlement = SettlementJournalEntry & {
  id: string | null;
  fileName: string | null;
  createdAt: string | null;
  /** SKU → catalog description, for the by-SKU table (missing = not in the catalog). */
  skuNames?: Record<string, string>;
  /** Who uploaded the file (first name from profiles); null if unknown. */
  uploadedBy?: string | null;
  /** The Fishbowl sales order this settlement was keyed as; null = not found. */
  fishbowl?: FishbowlAmazonOrder | null;
  /** The original uploaded file is kept and can be downloaded. */
  hasFile?: boolean;
  /** When someone ticked "in QuickBooks"; null = not yet; undefined = the column isn't there yet (db push pending). */
  qboEnteredAt?: string | null;
  /** First name of whoever ticked it. */
  qboEnteredBy?: string | null;
  /** SKU corrections made on this entry: the SKU in Amazon's file → the
   *  Fishbowl part (or the lines) it's booked as. `groups` already has them
   *  applied. undefined = the column isn't there yet (db push pending). */
  skuMap?: SkuMap;
  /** Units and Sales of each SKU as Amazon's file has it, before corrections. */
  skuSources?: Record<string, { units: number | null; sales: number }>;
};

/** One line a SKU is booked as when it's broken up (a kit into its parts). */
export type SkuSplitLine = { part: string; quantity: number; unitPrice: number };

/**
 * A correction to one SKU from Amazon's file: a part number (book it as that
 * part, at Amazon's own quantities and prices), or lines (book it as these
 * instead — one SKU can become several, e.g. a kit broken into its parts).
 * Lines must add up to the SKU's Sales, to the cent.
 */
export type SkuFix = string | SkuSplitLine[];
export type SkuMap = Record<string, SkuFix>;

const cents = (n: number) => Math.round(n * 100);
export const splitCents = (lines: SkuSplitLine[]) => lines.reduce((s, l) => s + l.quantity * cents(l.unitPrice), 0);

function cleanLines(raw: unknown): SkuSplitLine[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > 40) return null;
  const out: SkuSplitLine[] = [];
  for (const l of raw as Array<Record<string, unknown>>) {
    const part = typeof l?.part === "string" ? l.part.trim() : "";
    const quantity = Number(l?.quantity);
    const unitPrice = Number(l?.unitPrice);
    if (!part || !Number.isInteger(quantity) || quantity <= 0) return null;
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || Math.abs(unitPrice * 100 - cents(unitPrice)) > 1e-6) return null;
    out.push({ part, quantity, unitPrice: cents(unitPrice) / 100 });
  }
  return out;
}

/** A stored sku_map, cleaned: anything malformed is dropped. */
export function cleanSkuMap(raw: unknown): SkuMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: SkuMap = {};
  for (const [from, fix] of Object.entries(raw as Record<string, unknown>)) {
    if (!from) continue;
    if (typeof fix === "string") {
      if (fix.trim() && fix.trim() !== from) out[from] = fix.trim();
    } else {
      const lines = cleanLines(fix);
      if (lines) out[from] = lines;
    }
  }
  return out;
}

/** What Amazon's file says about each SKU, before any correction. */
export function skuSources(groups: SettlementLineGroup[]): Record<string, { units: number | null; sales: number }> {
  const out: Record<string, { units: number | null; salesCents: number }> = {};
  for (const g of groups) {
    if (!g.sku) continue;
    const s = (out[g.sku] ??= { units: null, salesCents: 0 });
    if (isUnitLine(g.transactionType, g.amountType, g.amountDescription)) {
      s.salesCents += g.cents;
      if (g.units != null) s.units = (s.units ?? 0) + g.units;
    }
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { units: v.units, sales: v.salesCents / 100 }]));
}

/**
 * The corrections that still hold for these groups: a SKU that's no longer in
 * the file is dropped, and so is a break-up whose lines no longer add up to
 * the SKU's Sales (the file was uploaded again with different numbers) — that
 * SKU goes back to how Amazon sent it, where it's seen and fixed again.
 */
export function liveSkuMap(groups: SettlementLineGroup[], map: SkuMap): SkuMap {
  const src = skuSources(groups);
  const out: SkuMap = {};
  for (const [from, fix] of Object.entries(map)) {
    if (!src[from]) continue;
    if (typeof fix !== "string" && splitCents(fix) !== cents(src[from].sales)) continue;
    out[from] = fix;
  }
  return out;
}

/** Share `total` cents across `weights`, exactly (largest remainders get the odd cents). */
function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!sum) return weights.map((_, i) => (i === 0 ? total : 0));
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map((x) => Math.trunc(x));
  let left = total - out.reduce((s, n) => s + n, 0);
  const order = exact.map((x, i) => ({ i, frac: Math.abs(x - Math.trunc(x)) })).sort((a, b) => b.frac - a.frac);
  for (let k = 0; left !== 0 && k < order.length; k++) {
    out[order[k].i] += Math.sign(left);
    left -= Math.sign(left);
  }
  return out;
}

/**
 * The line groups with the corrections applied. A renamed SKU just changes
 * name. A broken-up SKU becomes one set of groups per line: its Sales and
 * units are the lines' own, and everything else on the SKU (fees, shipping,
 * refunds…) is shared out by each line's share of Sales, so every column
 * still adds up to exactly what Amazon sent.
 */
export function applySkuMap(groups: SettlementLineGroup[], map: SkuMap): SettlementLineGroup[] {
  const live = liveSkuMap(groups, map);
  if (!Object.keys(live).length) return groups;
  return groups.flatMap((g) => {
    const fix = g.sku ? live[g.sku] : undefined;
    if (!fix) return [g];
    if (typeof fix === "string") return [{ ...g, sku: fix }];
    const lineCents = fix.map((l) => l.quantity * cents(l.unitPrice));
    const unit = isUnitLine(g.transactionType, g.amountType, g.amountDescription);
    const shares = unit ? lineCents : allocate(g.cents, lineCents);
    return fix.map((l, i) => ({
      ...g,
      sku: l.part,
      count: i === 0 ? g.count : 0,
      cents: shares[i],
      units: unit ? l.quantity : undefined,
    }));
  });
}

/**
 * Set (or with `fix` empty, remove) the correction for one SKU from Amazon's
 * file. Throws, in words for the person, when it can't be right.
 */
export function setSkuFix(groups: SettlementLineGroup[], map: SkuMap, from: string, fix: SkuFix | null): SkuMap {
  const src = skuSources(groups)[from];
  if (!src) throw new Error(`${from} isn't a SKU in this settlement's file.`);
  const next: SkuMap = { ...liveSkuMap(groups, map) };
  delete next[from];
  if (fix == null || fix === "" || fix === from) return next;
  if (typeof fix === "string") return { ...next, [from]: fix.trim() };
  const lines = cleanLines(fix);
  if (!lines) throw new Error("Each line needs a part, a whole quantity above zero and a price in dollars and cents.");
  const diff = splitCents(lines) - cents(src.sales);
  if (diff !== 0) {
    const usd = (c: number) => `$${(Math.abs(c) / 100).toFixed(2)}`;
    throw new Error(
      `The lines add up to ${usd(splitCents(lines))} but Amazon's Sales for ${from} is ${usd(cents(src.sales))} — ${usd(diff)} ${diff > 0 ? "over" : "short"}.`,
    );
  }
  return { ...next, [from]: lines };
}

/**
 * A hand-keyed Fishbowl sales order for customer "AMAZON - CUSTOMER": one per
 * settlement, Customer PO = the period ("9/24-10/8/2026"), one line per SKU at
 * units × price (so its total = the Sales column), shipped from Amazon Warehouse.
 */
export type FishbowlAmazonOrder = {
  num: string;
  status: string;
  customerPO: string;
  total: number;
  /** Part → units on the order (priced lines only; $0 kit components are left out). */
  units: Record<string, number>;
  /** Part → dollars on the order (same lines). */
  amounts?: Record<string, number>;
  /** "live" = read straight from Fishbowl because the 3×/day synced copy hasn't caught up yet. */
  source?: "sync" | "live";
};

/** One SKU where the Fishbowl order and the settlement file disagree. */
export type FishbowlLineDiff = {
  sku: string;
  amazonUnits: number;
  fishbowlUnits: number;
  amazonSales: number;
  fishbowlAmount: number | null;
  /** Plain-words reason for this one line. */
  explanation: string;
};

export type FishbowlComparison =
  | { state: "missing" }
  | {
      state: "ok" | "mismatch";
      num: string;
      status: string;
      /** Fishbowl order total minus the entry's Sales (0 = ties). */
      totalDiff: number;
      /** Lines that differ; null when the entry has no units (saved before they were kept). */
      diffs: FishbowlLineDiff[] | null;
      /** Plain-words summary of what probably happened, most likely cause first. */
      explanation: string[];
    };

const usd = (n: number) => `$${Math.abs(n).toFixed(2)}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/**
 * Compare a settlement with the Fishbowl sales order it was hand-keyed as,
 * SKU by SKU (units and dollars), and say in plain words what probably went
 * wrong. The usual mistake is keying units on the wrong SKU: the order total
 * still ties, but Fishbowl's inventory is off for both parts.
 */
export function compareWithFishbowl(je: Pick<SettlementJournalEntry, "groups" | "columns"> & {
  fishbowl?: FishbowlAmazonOrder | null;
}): FishbowlComparison {
  const fb = je.fishbowl;
  if (!fb) return { state: "missing" };
  const totalDiff = Math.round((fb.total - je.columns.sales) * 100) / 100;
  const { rows } = summarizeBySku(je.groups);
  const explanation: string[] = [];

  if (!rows.length || rows[0].units === null) {
    if (totalDiff !== 0)
      explanation.push(
        `The order total is ${usd(totalDiff)} ${totalDiff > 0 ? "more" : "less"} than Sales. Upload the settlement file again to see which SKU it's on.`,
      );
    return { state: totalDiff === 0 ? "ok" : "mismatch", num: fb.num, status: fb.status, totalDiff, diffs: null, explanation };
  }

  const amazon = new Map(rows.map((r) => [r.sku, r]));
  const parts = [...new Set([...rows.filter((r) => r.units || r.columns.sales).map((r) => r.sku), ...Object.keys(fb.units)])];
  const diffs: FishbowlLineDiff[] = [];
  for (const sku of parts.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) {
    const a = amazon.get(sku);
    const amazonUnits = a?.units ?? 0;
    const amazonSales = a?.columns.sales ?? 0;
    const fishbowlUnits = fb.units[sku] ?? 0;
    const fishbowlAmount = fb.amounts ? Math.round((fb.amounts[sku] ?? 0) * 100) / 100 : null;
    const unitsOff = amazonUnits !== fishbowlUnits;
    const dollarsOff = fishbowlAmount !== null && Math.abs(fishbowlAmount - amazonSales) >= 0.005;
    if (!unitsOff && !dollarsOff) continue;

    let why: string;
    if (!fishbowlUnits) why = `Amazon sold ${plural(amazonUnits, "unit")} (${usd(amazonSales)}) but it isn't on the Fishbowl order.`;
    else if (!amazonUnits)
      why = `Keyed ${plural(fishbowlUnits, "unit")} in Fishbowl, but Amazon sold none of this SKU in this settlement.`;
    else if (unitsOff) why = `Keyed ${fishbowlUnits}, Amazon sold ${amazonUnits}.`;
    else
      why = `Units match (${amazonUnits}) but the line is ${usd(fishbowlAmount ?? 0)} vs Amazon's ${usd(amazonSales)} — the price on the Fishbowl line differs.`;
    diffs.push({ sku, amazonUnits, fishbowlUnits, amazonSales, fishbowlAmount, explanation: why });
  }

  const over = diffs.filter((d) => d.fishbowlUnits > d.amazonUnits);
  const under = diffs.filter((d) => d.fishbowlUnits < d.amazonUnits);
  const lineDollars = (d: FishbowlLineDiff) => (d.fishbowlAmount ?? 0) - d.amazonSales;
  const netLines = Math.round(diffs.reduce((s, d) => s + lineDollars(d), 0) * 100) / 100;

  if (over.length && under.length && totalDiff === 0 && netLines === 0) {
    explanation.push(
      `Units were most likely keyed on the wrong SKU: the order total still matches because the extra ${over
        .map((d) => `${d.sku} (+${d.fishbowlUnits - d.amazonUnits}, ${usd(lineDollars(d))})`)
        .join(", ")} cost the same as the missing ${under
        .map((d) => `${d.sku} (−${d.amazonUnits - d.fishbowlUnits}, ${usd(lineDollars(d))})`)
        .join(", ")}.`,
    );
  } else if (diffs.length && totalDiff === 0) {
    explanation.push("The order total matches Sales, but the lines below don't — the differences cancel out in dollars.");
  } else if (totalDiff !== 0) {
    explanation.push(
      `The order total is ${usd(totalDiff)} ${totalDiff > 0 ? "more" : "less"} than Sales${
        diffs.length ? "; the lines below account for it" : ""
      }.`,
    );
  }
  if (over.length || under.length)
    explanation.push(
      `Fishbowl inventory is off until the order is corrected: ${[
        ...over.map((d) => `${d.sku} is ${d.fishbowlUnits - d.amazonUnits} lower than it should be`),
        ...under.map((d) => `${d.sku} is ${d.amazonUnits - d.fishbowlUnits} higher`),
      ].join("; ")}.`,
    );

  return {
    state: totalDiff === 0 && !diffs.length ? "ok" : "mismatch",
    num: fb.num,
    status: fb.status,
    totalDiff,
    diffs,
    explanation,
  };
}

/**
 * "9/24-10/8/2026" / "12/18-1/1/2026" / "03/12-03/26/2026" → ISO start/end.
 * The year is only on the end date; a start month after the end month is the
 * year before.
 */
export function parseAmazonPoPeriod(po: string): { start: string; end: string } | null {
  const m = po.trim().match(/^(\d{1,2})\/(\d{1,2})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [sm, sd, em, ed, y] = m.slice(1).map(Number);
  const iso = (yy: number, mm: number, dd: number) =>
    `${yy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
  return { start: iso(sm > em ? y - 1 : y, sm, sd), end: iso(y, em, ed) };
}

/** amazon_settlements column for each JE column. */
export const JE_DB_COLUMNS: Record<JeColumn, string> = {
  sales: "sales",
  shipping: "shipping",
  amazonFees: "amazon_fees",
  advertising: "advertising",
  promoRebates: "promo_rebates",
  fbaFees: "fba_fees",
  refundedSales: "refunded_sales",
  other: "other",
};

export function classifyLine(
  transactionType: string,
  amountType: string,
  amountDescription: string
): JeColumn {
  const tt = transactionType.trim().toLowerCase();
  const at = amountType.trim().toLowerCase();
  const ad = amountDescription.trim().toLowerCase();

  if (tt === "refund") return "refundedSales";

  if (at === "itemprice") {
    if (ad === "principal") return "sales";
    if (ad === "shipping") return "shipping";
    return "other"; // Tax / ShippingTax / GiftWrap… — tax nets out against ItemWithheldTax
  }
  if (at === "itemfees") return "amazonFees";
  if (at === "cost of advertising") return "advertising";
  if (at === "promotion" && ad === "shipping") return "promoRebates";
  if (tt === "fbafees") return "fbaFees";
  if (ad === "inbound transportation fee") return "fbaFees";
  return "other";
}

const toCents = (raw: string): number => {
  const n = Number(raw.replace(/,/g, "").trim());
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};

const fmtDate = (ymd: string) => {
  const [y, m, d] = ymd.split("-");
  return y && m && d ? `${m}/${d}/${y}` : ymd;
};

export class SettlementParseError extends Error {}

export function parseSettlementReport(text: string): SettlementJournalEntry {
  const rows = text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .filter((r) => r.trim() !== "")
    .map((r) => r.split("\t"));

  const header = rows[0]?.map((h) => h.trim().toLowerCase()) ?? [];
  const col = (name: string) => header.indexOf(name);
  const iId = col("settlement-id");
  const iStart = col("settlement-start-date");
  const iEnd = col("settlement-end-date");
  const iDeposit = col("deposit-date");
  const iTotal = col("total-amount");
  const iCurrency = col("currency");
  const iTt = col("transaction-type");
  const iAt = col("amount-type");
  const iAd = col("amount-description");
  const iAmt = col("amount");
  const iSku = col("sku");
  const iQty = col("quantity-purchased");
  if ([iId, iTt, iAt, iAd, iAmt].some((i) => i < 0)) {
    throw new SettlementParseError(
      "This doesn't look like an Amazon settlement report — expected the tab-separated flat file with settlement-id, transaction-type, amount-type, amount-description and amount columns."
    );
  }

  let settlementId = "";
  let startDate = "";
  let endDate = "";
  let depositDate = "";
  let currency = "USD";
  let reportedCents: number | null = null;
  const groups = new Map<string, SettlementLineGroup>();
  let lineCount = 0;

  for (const r of rows.slice(1)) {
    const cell = (i: number) => (i >= 0 ? (r[i] ?? "").trim() : "");
    if (!settlementId) settlementId = cell(iId);

    // The summary row: totals + period, no transaction.
    if (!cell(iTt) && cell(iTotal)) {
      startDate = cell(iStart).slice(0, 10);
      endDate = cell(iEnd).slice(0, 10);
      depositDate = cell(iDeposit).slice(0, 10);
      currency = cell(iCurrency) || currency;
      reportedCents = toCents(cell(iTotal));
      continue;
    }
    if (!cell(iAmt)) continue;

    const tt = cell(iTt);
    const at = cell(iAt);
    const ad = cell(iAd);
    const sku = cell(iSku);
    const key = `${sku}\u0000${tt}\u0000${at}\u0000${ad}`;
    const g = groups.get(key) ?? {
      column: classifyLine(tt, at, ad),
      sku,
      transactionType: tt,
      amountType: at,
      amountDescription: ad,
      count: 0,
      cents: 0,
    };
    g.count++;
    g.cents += toCents(cell(iAmt));
    if (isUnitLine(tt, at, ad)) g.units = (g.units ?? 0) + (Number(cell(iQty)) || 0);
    groups.set(key, g);
    lineCount++;
  }

  if (lineCount === 0) {
    throw new SettlementParseError("The report has no transaction lines.");
  }

  const cents = Object.fromEntries(JE_COLUMNS.map((c) => [c, 0])) as Record<JeColumn, number>;
  for (const g of groups.values()) cents[g.column] += g.cents;
  const totalCents = JE_COLUMNS.reduce((s, c) => s + cents[c], 0);

  return {
    settlementId,
    startDate,
    endDate,
    depositDate,
    currency,
    label: startDate && endDate ? `${fmtDate(startDate)} to ${fmtDate(endDate)}` : settlementId,
    columns: Object.fromEntries(JE_COLUMNS.map((c) => [c, cents[c] / 100])) as Record<JeColumn, number>,
    total: totalCents / 100,
    reportedTotal: reportedCents === null ? null : reportedCents / 100,
    reconciles: reportedCents === null || reportedCents === totalCents,
    groups: [...groups.values()].sort(
      (a, b) => JE_COLUMNS.indexOf(a.column) - JE_COLUMNS.indexOf(b.column) || a.cents - b.cents
    ),
    lineCount,
  };
}

/** Units Amazon sold in the settlement; null for entries saved before units were kept. */
export function entryUnits(groups: SettlementLineGroup[]): number | null {
  if (!groups.some((g) => g.units !== undefined)) return null;
  return groups.reduce((s, g) => s + (g.units ?? 0), 0);
}

/** The groups with SKUs merged away: the by-line-type breakdown. */
export function groupsByType(groups: SettlementLineGroup[]): SettlementLineGroup[] {
  const merged = new Map<string, SettlementLineGroup>();
  for (const g of groups) {
    const key = `${g.transactionType}\u0000${g.amountType}\u0000${g.amountDescription}`;
    const m = merged.get(key) ?? { ...g, sku: undefined, count: 0, cents: 0, units: undefined };
    m.count += g.count;
    m.cents += g.cents;
    if (g.units !== undefined) m.units = (m.units ?? 0) + g.units;
    merged.set(key, m);
  }
  return [...merged.values()].sort(
    (a, b) => JE_COLUMNS.indexOf(a.column) - JE_COLUMNS.indexOf(b.column) || a.cents - b.cents
  );
}

/** One product's share of a settlement, in the journal-entry columns. */
export type SkuSummary = {
  sku: string;
  /** Units sold (null on entries saved before units were kept). */
  units: number | null;
  columns: Record<JeColumn, number>;
  total: number;
};

/**
 * The entry by SKU (Amazon Data by SKU). Lines with no SKU — advertising,
 * storage, inbound, subscription — land in `unassigned`, so the SKU rows plus
 * it always add back to the entry. `hasSkus` is false for entries saved
 * before SKUs were kept.
 */
export function summarizeBySku(groups: SettlementLineGroup[]): {
  hasSkus: boolean;
  rows: SkuSummary[];
  unassigned: SkuSummary;
} {
  const cents = new Map<string, Record<JeColumn, number>>();
  const units = new Map<string, number>();
  // Entries saved before units were kept carry no `units` anywhere.
  const hasUnits = groups.some((g) => g.units !== undefined);
  for (const g of groups) {
    const sku = g.sku ?? "";
    const c = cents.get(sku) ?? (Object.fromEntries(JE_COLUMNS.map((k) => [k, 0])) as Record<JeColumn, number>);
    c[g.column] += g.cents;
    cents.set(sku, c);
    if (g.units) units.set(sku, (units.get(sku) ?? 0) + g.units);
  }
  const toSummary = (sku: string, c: Record<JeColumn, number> | undefined): SkuSummary => {
    const cols = Object.fromEntries(JE_COLUMNS.map((k) => [k, (c?.[k] ?? 0) / 100])) as Record<JeColumn, number>;
    return {
      sku,
      units: hasUnits ? units.get(sku) ?? 0 : null,
      columns: cols,
      total: JE_COLUMNS.reduce((s, k) => s + (c?.[k] ?? 0), 0) / 100,
    };
  };
  const rows = [...cents.entries()]
    .filter(([sku]) => sku !== "")
    .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
    .map(([sku, c]) => toSummary(sku, c));
  return {
    hasSkus: groups.some((g) => g.sku !== undefined),
    rows,
    unassigned: toSummary("", cents.get("")),
  };
}

/* ---------------- Missing settlement periods ---------------- */

/** Amazon settles every 14 days; each period starts the day the last one ended. */
export const SETTLEMENT_DAYS = 14;
/** The deposit lands about 2 days after a period ends. */
export const DEPOSIT_LAG_DAYS = 2;

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export type MissingPeriod = {
  start: string;
  end: string;
  /** When Amazon's deposit for it should have landed / will land. */
  expectedDeposit: string;
  /** "gap" = between two saved entries; "due" = after the latest one, deposit date reached. */
  kind: "gap" | "due";
  /** "09/24/2026 to 10/08/2026", like an entry's label. */
  label: string;
};

/** Task-list title for a period — also how the cron avoids adding it twice. */
export const settlementTaskName = (p: Pick<MissingPeriod, "label">) => `Amazon settlement ${p.label}: upload + key in Fishbowl`;

const periodLabel = (start: string, end: string) => {
  const f = (ymd: string) => `${ymd.slice(5, 7)}/${ymd.slice(8, 10)}/${ymd.slice(0, 4)}`;
  return `${f(start)} to ${f(end)}`;
};

/**
 * Settlement periods with no saved entry, from the first saved entry up to
 * today: gaps between saved entries (split into 14-day periods), and every
 * period after the latest entry whose deposit date has arrived.
 */
export function findMissingPeriods(entries: { startDate: string; endDate: string }[], today: string): MissingPeriod[] {
  const sorted = entries.filter((e) => e.startDate && e.endDate).sort((a, b) => a.startDate.localeCompare(b.startDate));
  const out: MissingPeriod[] = [];
  const push = (start: string, end: string, kind: MissingPeriod["kind"]) =>
    out.push({ start, end, expectedDeposit: addDays(end, DEPOSIT_LAG_DAYS), kind, label: periodLabel(start, end) });

  for (let i = 1; i < sorted.length; i++) {
    let start = sorted[i - 1].endDate;
    const until = sorted[i].startDate;
    while (start < until) {
      const end = addDays(start, SETTLEMENT_DAYS) < until ? addDays(start, SETTLEMENT_DAYS) : until;
      push(start, end, "gap");
      start = end;
    }
  }
  const latest = sorted[sorted.length - 1];
  if (latest) {
    for (let start = latest.endDate; addDays(start, SETTLEMENT_DAYS + DEPOSIT_LAG_DAYS) <= today; start = addDays(start, SETTLEMENT_DAYS)) {
      push(start, addDays(start, SETTLEMENT_DAYS), "due");
    }
  }
  return out;
}

/** The next settlement after the latest saved one (for "next deposit ≈ …"). */
export function nextExpectedPeriod(entries: { startDate: string; endDate: string }[]): MissingPeriod | null {
  const latest = [...entries].sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
  if (!latest?.endDate) return null;
  const end = addDays(latest.endDate, SETTLEMENT_DAYS);
  return { start: latest.endDate, end, expectedDeposit: addDays(end, DEPOSIT_LAG_DAYS), kind: "due", label: periodLabel(latest.endDate, end) };
}
