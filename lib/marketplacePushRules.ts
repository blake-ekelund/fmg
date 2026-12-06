/**
 * What a push from FMG to a marketplace listing may change, and each site's
 * limits on those fields. No database and no network here, so it is all
 * unit-tested (lib/__tests__/marketplacePushRules.test.ts); lib/marketplacePush.ts
 * does the reading and writing.
 *
 * It pushes, on listings that already exist: the description, the wholesale
 * price, the retail price and the UPC (Faire calls it the GTIN). Names, short
 * descriptions and minimums are left alone (photos: lib/marketplaceImagePush.ts).
 *
 * NOTHING HERE RUNS ON ITS OWN. Every push is a person's click.
 *
 * Where the limits come from:
 *   MarketTime  its published API spec (publicapi.markettime.com/v3/api-docs):
 *               description is at most 1,000 characters. No listing on the
 *               account has a line break in its description, so we send one line.
 *               upc1 is at most 30 characters; we only send 8 to 14 digits.
 *   Faire       its API docs (developers.faire.com/docs): description is at
 *               most 3,000 characters, plain text. Prices are per variant and
 *               per region, in minor units (cents) with a currency. A variant's
 *               gtin is digits only, 8, 12, 13 or 14 long, with a valid check
 *               digit. It can be set or changed by API but not cleared.
 * Neither site documents price rules, so the ones here are ours (a price above
 * zero, wholesale below retail). Anything a site rejects that isn't written
 * down comes back as its own error when we push, is shown as is, and is logged.
 */

export type PushSite = "markettime" | "faire";
export type PushField = "description" | "wholesale" | "retail" | "upc";

export const PUSH_FIELDS: PushField[] = ["description", "wholesale", "retail", "upc"];
export const FIELD_LABEL: Record<PushField, string> = {
  description: "Description",
  wholesale: "Wholesale price",
  retail: "Retail price",
  upc: "UPC",
};
export const SITE_NAME: Record<PushSite, string> = { markettime: "MarketTime", faire: "Faire" };

export const DESCRIPTION_MAX: Record<PushSite, number> = { markettime: 1000, faire: 3000 };
/** Above this we assume a typo, not a price. */
export const PRICE_MAX = 10_000;
/** A price moving by this share or more is pointed out before it is pushed. */
export const LARGE_CHANGE = 0.4;

/** What FMG holds. `description` is already plain text. */
export type FmgValues = { description: string; wholesale: number | null; retail: number | null; upc?: string | null };

/** What the listing holds right now. */
export type SiteValues = {
  description: string;
  wholesale: number | null;
  retail: number | null;
  /** MarketTime: upc1. Faire: the variant's gtin. */
  upc?: string;
  /** Faire: how many products (SKUs) share this listing's description. */
  sharedBy: number;
  /** Faire: how many regional prices the variant has, and in which currency. */
  priceRegions: number;
  currency: string | null;
};

export type LineAction = "change" | "same" | "blocked" | "skip";

export type PlanLine = {
  field: PushField;
  label: string;
  kind: "text" | "money";
  /** On the site now. */
  from: string | number | null;
  /** What FMG would send. */
  to: string | number | null;
  action: LineAction;
  /** Why it is blocked or skipped. */
  reason?: string;
  /** Allowed, but worth a second look. */
  warning?: string;
  /** The site's limit and where this value sits against it. */
  limit?: string;
};

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
const cents = (v: number) => Math.round(v * 100);
const usable = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;

/** The description as the site will hold it. MarketTime gets a single line. */
export function descriptionFor(site: PushSite, plain: string): string {
  const text = plain.replace(/\r\n?/g, "\n").trim();
  return site === "markettime" ? text.replace(/\s*\n+\s*/g, " ").replace(/ {2,}/g, " ") : text;
}

function descriptionLine(site: PushSite, fmg: FmgValues, now: SiteValues): PlanLine {
  const to = descriptionFor(site, fmg.description);
  const max = DESCRIPTION_MAX[site];
  const line: PlanLine = { field: "description", label: FIELD_LABEL.description, kind: "text", from: now.description || null, to: to || null, action: "change" };
  if (!to) return { ...line, action: "skip", reason: "FMG has no description for this product." };
  line.limit = `${to.length.toLocaleString("en-US")} of ${max.toLocaleString("en-US")} characters`;
  if (fold(to) === fold(now.description)) return { ...line, action: "same" };
  if (to.length > max) {
    return { ...line, action: "blocked", reason: `${SITE_NAME[site]} allows ${max.toLocaleString("en-US")} characters and FMG's description is ${to.length.toLocaleString("en-US")}. Shorten it in FMG first.` };
  }
  if (site === "faire" && now.sharedBy > 1) {
    return { ...line, action: "blocked", reason: `This Faire listing holds ${now.sharedBy} products that share one description, so one product's text can't replace it.` };
  }
  return line;
}

function priceLine(site: PushSite, field: "wholesale" | "retail", fmg: FmgValues, now: SiteValues): PlanLine {
  const from = now[field];
  const raw = fmg[field];
  const line: PlanLine = { field, label: FIELD_LABEL[field], kind: "money", from, to: raw, action: "change", limit: "Above $0, wholesale below retail" };
  if (!usable(raw)) return { ...line, to: null, action: "skip", reason: `FMG has no ${field} price for this product.` };
  const to = cents(raw) / 100;
  line.to = to;
  if (from !== null && cents(from) === cents(to)) return { ...line, action: "same" };
  if (to > PRICE_MAX) return { ...line, action: "blocked", reason: `$${to.toFixed(2)} is above the $${PRICE_MAX.toLocaleString("en-US")} ceiling we push. Check the price in FMG.` };
  if (site === "faire" && now.priceRegions !== 1) {
    return { ...line, action: "blocked", reason: now.priceRegions === 0 ? "This Faire listing has no price set to replace." : "This Faire listing is priced for more than one region, which this push doesn't handle yet." };
  }
  if (site === "faire" && now.currency !== "USD") return { ...line, action: "blocked", reason: `This Faire listing is priced in ${now.currency ?? "an unknown currency"}, not US dollars.` };
  if (usable(from) && Math.abs(to - from) / from >= LARGE_CHANGE) {
    line.warning = `A large change: $${from.toFixed(2)} to $${to.toFixed(2)}. Check FMG's price is for the same unit the site sells (each, not a case or a display).`;
  }
  return line;
}

/** Digits only, leading zeros dropped: how two barcodes are told apart. */
const barcode = (s: string) => s.replace(/\D/g, "").replace(/^0+/, "");

/** Is the last digit the right GS1 check digit for the ones before it? */
export function checkDigitOk(digits: string): boolean {
  if (!/^\d{2,}$/.test(digits)) return false;
  let sum = 0;
  // From the digit left of the check digit, weights go 3, 1, 3, 1 …
  for (let i = digits.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(digits[i]) * w;
  return (10 - (sum % 10)) % 10 === Number(digits[digits.length - 1]);
}

function upcLine(site: PushSite, fmg: FmgValues, now: SiteValues): PlanLine {
  const to = String(fmg.upc ?? "").trim();
  const from = String(now.upc ?? "").trim();
  const faire = site === "faire";
  const limit = faire ? "8, 12, 13 or 14 digits with a valid check digit" : "8 to 14 digits";
  const line: PlanLine = { field: "upc", label: FIELD_LABEL.upc, kind: "text", from: from || null, to: to || null, action: "change", limit };
  if (!to) return { ...line, action: "skip", reason: "FMG has no barcode for this product." };
  if (barcode(to) === barcode(from)) return { ...line, action: "same" };
  if (!faire) {
    if (!/^\d{8,14}$/.test(to)) return { ...line, action: "blocked", reason: `"${to}" isn't a barcode of 8 to 14 digits. Fix it in FMG first.` };
    return line;
  }
  // Faire stores it as the variant's GTIN and refuses anything that isn't one.
  if (!/^(\d{8}|\d{12,14})$/.test(to)) {
    return { ...line, action: "blocked", reason: `Faire takes a barcode of 8, 12, 13 or 14 digits and "${to}" isn't one. Fix it in FMG first.` };
  }
  if (!checkDigitOk(to)) {
    return { ...line, action: "blocked", reason: `"${to}" has the wrong last digit for a barcode, so Faire would refuse it. Check it against the product's label and fix it in FMG.` };
  }
  if (!from) line.warning = "Faire has no barcode for this yet. Once sent it can be changed from here but not removed, so undo won't take it off.";
  return line;
}

/** Every pushable field for one listing: what is there now, what FMG would send, and whether it may go. */
export function planLines(site: PushSite, fmg: FmgValues, now: SiteValues): PlanLine[] {
  return [descriptionLine(site, fmg, now), priceLine(site, "wholesale", fmg, now), priceLine(site, "retail", fmg, now), upcLine(site, fmg, now)];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", ndash: "–", mdash: "—", trade: "™", reg: "®" };

/** HTML → readable plain text (what the marketplaces store). */
export function plainText(html: unknown): string {
  if (typeof html !== "string") return "";
  return html
    .replace(/<\s*(br|\/p|\/div|\/li|\/h[1-6])\s*\/?\s*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m)
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Can exactly these fields be pushed? Returns why not, or null. Catches a
 * blocked or unchanged field being asked for, and a pair of prices that would
 * leave wholesale at or above retail once only the chosen ones are sent.
 */
export function selectionProblem(lines: PlanLine[], chosen: PushField[]): string | null {
  if (!chosen.length) return "Choose at least one change to push.";
  for (const f of chosen) {
    const l = lines.find((x) => x.field === f);
    if (!l) return `${f} isn't something this push can change.`;
    if (l.action === "blocked" || l.action === "skip") return `${l.label}: ${l.reason}`;
    if (l.action === "same") return `${l.label} already matches FMG.`;
  }
  const after = (f: "wholesale" | "retail"): number | null => {
    const l = lines.find((x) => x.field === f);
    const v = l && chosen.includes(f) ? l.to : (l?.from ?? null);
    return typeof v === "number" && v > 0 ? v : null;
  };
  const w = after("wholesale");
  const r = after("retail");
  if ((chosen.includes("wholesale") || chosen.includes("retail")) && w !== null && r !== null && w >= r) {
    return `That would leave wholesale at $${w.toFixed(2)} and retail at $${r.toFixed(2)}. Wholesale has to be below retail.`;
  }
  return null;
}

/** Does the site hold what we sent? Text is compared as read, so spacing the site tidies doesn't count. */
export function landed(line: Pick<PlanLine, "kind">, sent: string | number | null, got: string | number | null): boolean {
  if (line.kind === "money") return typeof sent === "number" && typeof got === "number" && cents(sent) === cents(got);
  return fold(String(sent ?? "")) === fold(String(got ?? ""));
}
