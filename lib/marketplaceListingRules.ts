/**
 * Where a product is live on MarketTime and Faire, and what a NEW listing on
 * either would say. No database and no network, so it is all unit-tested
 * (lib/__tests__/marketplaceListingRules.test.ts). lib/marketplaceListing.ts
 * does the reading and writing.
 *
 * What "live" means on each site (read off the account, 2026-12-16):
 *   MarketTime  available AND shown on the website. `isPublic` is NOT the
 *               switch: 66 items say false and are still available to order.
 *   Faire       lifecycle_state PUBLISHED. DRAFT and UNPUBLISHED are hidden.
 *
 * Create hidden first. Faire drafts are published from the Faire brand portal.
 */
import {
  DESCRIPTION_MAX,
  PRICE_MAX,
  SITE_NAME,
  checkDigitOk,
  descriptionFor,
  plainText,
  type PushSite,
} from "@/lib/marketplacePushRules";

type Rec = Record<string, unknown>;

/** A deleted MarketTime item still reserves its number. Only "none" allows a POST. */
export type ListingState = "none" | "hidden" | "live" | "ended" | "deleted" | "pending";

export const LISTING_LABEL: Record<ListingState, string> = {
  none: "Not listed", hidden: "Hidden", live: "Live", ended: "Discontinued",
  deleted: "Deleted · restore existing item", pending: "Verification pending",
};

export function markettimeState(item: Rec | null | undefined): ListingState {
  if (!item) return "none";
  if ([true, 1, "1", "true"].includes(item.recordDeleted as string | number | boolean)) return "deleted";
  if (item.discontinued === true) return "ended";
  return item.isAvailable !== false && item.showOnWebsite !== false ? "live" : "hidden";
}

export function faireState(product: Rec | null | undefined): ListingState {
  if (!product || product.lifecycle_state === "DELETED") return "none";
  return product.lifecycle_state === "PUBLISHED" ? "live" : "hidden";
}

/** The fields that switch a MarketTime item on or off. */
export function markettimeSwitch(item: Rec, live: boolean): Rec {
  if (!live) return { isAvailable: false, showOnWebsite: false };
  // An item we created hidden also says it isn't public. Any other item's
  // `isPublic` is the team's own setting and is left alone.
  const oursHidden = item.showOnWebsite === false && item.isPublic === false;
  return { isAvailable: true, showOnWebsite: true, ...(oursHidden ? { isPublic: true } : {}) };
}

/* ── A new listing ────────────────────────────────────────────────────── */

/** MarketTime's published cap. Faire publishes none. */
export const NAME_MAX: Partial<Record<PushSite, number>> = { markettime: 50 };
/** Faire's published cap on the short description. */
export const FAIRE_SHORT_MAX = 75;

export type ListingSource = {
  sku: string;
  name: string;
  description: string | null;
  short: string | null;
  wholesale: number | null;
  retail: number | null;
  casePack: number | null;
  upc: string | null;
  photos: number;
  /** Units we can sell; null = no count on file. */
  stock: number | null;
};

/** What a similar listing of ours already says, so a new one is filed the same way. */
export type ListingReference = { sku: string; typeId?: string; typeName?: string; tariffCode?: string; madeIn?: string };

export type ListingChoice = { name: string; typeId?: string | null };

export function nameProblem(site: PushSite, name: string): string | null {
  const n = name.trim();
  if (!n) return "Give the listing a name.";
  const max = NAME_MAX[site];
  return max && n.length > max ? `${SITE_NAME[site]} allows ${max} characters in a name and this is ${n.length}.` : null;
}

const price = (v: number | null): v is number => v !== null && Number.isFinite(v) && v > 0;
const digits = (v: string | null) => (v ?? "").replace(/\D/g, "");
const upcOk = (v: string) => [8, 12, 13, 14].includes(v.length) && checkDigitOk(v);

/** Why this product can't be listed yet. Empty = it can. The name and type are checked separately: they are picked on the page. */
export function listingProblems(site: PushSite, p: ListingSource): string[] {
  const out: string[] = [];
  const description = descriptionFor(site, plainText(p.description));
  const max = DESCRIPTION_MAX[site];
  if (!description) out.push("It has no long description. Add one on the Details tab.");
  else if (description.length > max) {
    out.push(`Its description is ${description.length.toLocaleString("en-US")} characters and ${SITE_NAME[site]} allows ${max.toLocaleString("en-US")}. Shorten it on the Details tab.`);
  }
  if (!price(p.wholesale)) out.push("It has no wholesale price.");
  if (!price(p.retail)) out.push("It has no retail price.");
  if (price(p.wholesale) && price(p.retail) && p.wholesale >= p.retail) out.push("Its wholesale price has to be below its retail price.");
  if ((p.wholesale ?? 0) > PRICE_MAX || (p.retail ?? 0) > PRICE_MAX) out.push(`A price is above $${PRICE_MAX.toLocaleString("en-US")}, which looks like a typo.`);
  if (!p.casePack || !Number.isInteger(p.casePack) || p.casePack < 1) out.push("It has no case pack, which sets how many a shop must order.");
  if (!p.photos) out.push("It has no photos. Add some on the Media tab.");
  if (digits(p.upc) && !upcOk(digits(p.upc))) out.push(`Its UPC (${p.upc}) isn't a valid barcode number.`);
  return out;
}

/** Worth knowing, but not a reason to stop. */
export function listingWarnings(site: PushSite, p: ListingSource, older: { sku: string; title: string } | null): string[] {
  const out: string[] = [];
  if (older) {
    out.push(
      `${older.sku} is already on ${SITE_NAME[site]} as "${older.title}", with the same product name. This makes a second listing${site === "faire" ? ", which starts with no reviews" : ""}. Take ${older.sku} down when you stop selling it.`,
    );
  }
  if (!digits(p.upc)) out.push("It has no UPC. You can add one later and push it.");
  if (p.stock === null) out.push(`There is no stock count for it yet, so ${SITE_NAME[site]} won't limit how many shops can order.`);
  else if (p.stock === 0) out.push("It has no stock right now.");
  if (site === "faire" && plainText(p.short).length > FAIRE_SHORT_MAX) {
    out.push(`Its short description is over Faire's ${FAIRE_SHORT_MAX} characters, so it's left off.`);
  }
  return out;
}

/** The whole record for POST /items. Hidden until switched on. */
export function markettimeBody(p: ListingSource, choice: ListingChoice, manufacturerID: string, today: string): Rec {
  const upc = digits(p.upc);
  return {
    itemNumber: p.sku,
    manufacturerID,
    name: choice.name.trim(),
    description: descriptionFor("markettime", plainText(p.description)),
    unitPrice: p.wholesale,
    retailPrice: p.retail,
    unitQty: 1,
    unitOfMeasure: "EA",
    caseQuantity: 1,
    minimumQuantity: p.casePack,
    quantityIncrement: p.casePack,
    ...(upc ? { upc1: upc } : {}),
    ...(p.stock !== null ? { qtyAvailable: p.stock, qtyAvailableUpdated: today } : {}),
    isAvailable: false,
    showOnWebsite: false,
    isPublic: false,
    discontinued: false,
  };
}

/** The whole product for POST /products, as a draft with one option. */
export function faireBody(p: ListingSource, choice: ListingChoice, ref: ListingReference | null, token: string): Rec {
  const upc = digits(p.upc);
  const short = plainText(p.short).replace(/\s*\n+\s*/g, " ");
  const money = (v: number | null) => ({ amount_minor: Math.round((v ?? 0) * 100), currency: "USD" });
  return {
    idempotence_token: token,
    lifecycle_state: "DRAFT",
    name: choice.name.trim(),
    description: descriptionFor("faire", plainText(p.description)),
    ...(short && short.length <= FAIRE_SHORT_MAX ? { short_description: short } : {}),
    unit_multiplier: p.casePack,
    minimum_order_quantity: p.casePack,
    allow_sales_when_out_of_stock: false,
    ...(choice.typeId ? { taxonomy_type: { id: choice.typeId } } : {}),
    ...(ref?.madeIn ? { made_in_country: ref.madeIn } : {}),
    variants: [
      {
        idempotence_token: `${token}-v`,
        sku: p.sku,
        ...(upc ? { gtin: upc } : {}),
        ...(p.stock !== null ? { available_quantity: p.stock } : {}),
        ...(ref?.tariffCode ? { tariff_code: ref.tariffCode } : {}),
        options: [],
        prices: [{ geo_constraint: { country: "USA" }, wholesale_price: money(p.wholesale), retail_price: money(p.retail) }],
      },
    ],
  };
}

/* ── Finding a similar listing ────────────────────────────────────────── */

const family = (sku: string) => sku.toUpperCase().split("-").slice(0, 2).join("-");
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/**
 * `older`: another code with exactly the same product name that is already on
 * the site (a re-coded product). `like`: what to copy the filing from, the
 * older listing first, then one of the same family (100-00-xx).
 */
export function similarListings(
  me: { sku: string; name: string },
  listed: { sku: string; name: string | null; title: string }[],
): { older: { sku: string; title: string } | null; like: string | null } {
  const key = me.sku.toUpperCase();
  const rest = listed.filter((l) => l.sku.toUpperCase() !== key);
  const twin = fold(me.name) ? rest.find((l) => l.name && fold(l.name) === fold(me.name)) : undefined;
  const kin = rest.find((l) => family(l.sku) === family(me.sku));
  return { older: twin ? { sku: twin.sku, title: twin.title } : null, like: (twin ?? kin)?.sku ?? null };
}
