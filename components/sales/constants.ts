/**
 * Shared vocabulary for the sales-analysis page.
 *
 * The fragrance whitelist and the trailing-month math used to be copy-pasted
 * into SalesPage and TTMMatrix independently, so the chart series and the
 * matrix rows could silently drift apart. One definition, imported by both.
 */

export type MatrixMode = "products" | "fragrances";

/** Which slice of the business a sales-analysis page is reading. */
export type SalesChannel = "all" | "wholesale" | "d2c";

export const CHANNEL_LABEL: Record<SalesChannel, string> = {
  all: "All",
  wholesale: "Wholesale",
  d2c: "D2C",
};


/** Fragrances broken out by name; everything else folds into "Other". */
export const ALLOWED_FRAGRANCES = new Set([
  "Sea Salt",
  "Grapefruit",
  "Lavender",
  "Eucalyptus",
  "Coconut",
  "Agave Pear",
  "Cypres",
  "Orange Ginger",
]);

export const OTHER_LABEL = "Other";

/**
 * Product lines that are sold as one product PER personality or flavour, so
 * each sale carries its own name ("Hot Mom Club – Mini Hand Creme l Sassy +
 * Co", "Coconut SPF 30 Lip Butter"). Left alone, by-product view scatters them
 * into ~80 small rows that all fall past the top 15: in 2026 that hid about
 * $160K of Sassy and $44K of lip butter inside "Other". Rolled up here, each
 * is one row that ranks on its real total and opens to its products.
 *
 * Sassy is one row per kind of product (hand creme, gift sets, lip butter,
 * body butter, displays), read from the part number's first digits — the same
 * way Natural Inspirations shows "Mini Hand Creme" rather than the whole brand.
 *
 * Natural Inspirations products need none of this — "Mini Hand Creme" is
 * already one name across its fragrances. Returns null for those.
 */
export function productGroup(r: {
  productnum?: string | null;
  brand?: string | null;
}): string | null {
  const num = r.productnum ?? "";
  if ((r.brand ?? "").toLowerCase() === "sassy") {
    if (/^12\d-/.test(num)) return "Sassy Mini Hand Creme";
    if (/^13\d-/.test(num)) return "Sassy Mini Body Butter";
    if (/^22\d-/.test(num)) return "Sassy Lip Butter";
    if (/^4\d\d-/.test(num)) return "Sassy Gift Sets";
    if (/^5\d\d-/.test(num)) return "Sassy Displays";
    return "Sassy (other)";
  }
  if (/^220-/.test(num)) return "Lip Butter";
  return null;
}

/** The by-product row a sale belongs to: its group, else its own name. */
export function productRowKey(r: {
  productnum?: string | null;
  brand?: string | null;
  display_name: string | null;
}): string {
  return productGroup(r) ?? r.display_name ?? "Unknown";
}

/** A grouped product's own name, without the storefront's title suffix. */
export function productShortName(name: string | null): string {
  return (name ?? "Unknown").replace(/\s+[l|]\s+Sassy \+ Co\s*$/i, "").trim() || "Unknown";
}

/** How many products the "products" mode breaks out before folding to Other. */
export const TOP_PRODUCT_LIMIT = 15;

/** First-of-month key, e.g. (2026, 0) -> "2026-01-01". `jsMonth` is 0-based. */
export function ym(year: number, jsMonth: number) {
  return `${year}-${String(jsMonth + 1).padStart(2, "0")}-01`;
}

/** The 12 month keys ending at (endYear, endMonth), oldest first. `endMonth` is 1-based. */
export function getTrailingMonths(endYear: number, endMonth: number) {
  const months: string[] = [];
  let y = endYear;
  let m = endMonth - 1;

  for (let i = 0; i < 12; i++) {
    months.push(ym(y, m));
    m--;
    if (m < 0) {
      m = 11;
      y--;
    }
  }

  return months.reverse();
}

export function formatMonthLabel(monthKey: string) {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", {
    month: "short",
    year: "2-digit",
  });
}

export function rowTTM(months: string[], byMonth: Record<string, number>) {
  return months.reduce((sum, m) => sum + (byMonth[m] ?? 0), 0);
}

/** Plain thousands-separated integer — callers add their own "$". */
export function fmtMoney(n: number) {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

/** Compact money for tight spots: $1.2M / $340K / $980. */
export function fmtMoneyCompact(n: number) {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n)}`;
}

/**
 * Percent change vs a prior value. Returns null when there's no prior base to
 * compare against — a delta off a zero base is "new", not "+∞%".
 */
export function pctChange(current: number, prior: number): number | null {
  if (!prior) return null;
  return (current - prior) / prior;
}
