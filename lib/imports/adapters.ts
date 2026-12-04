import { supabaseServer } from "@/lib/supabaseServer";
import { canEditCatalog } from "@/lib/catalogAccess";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import type { ExistingRecord, FieldDef, ImportKind } from "./engine";

/**
 * What can be mass-imported, and for each: which fields may change, how a
 * line finds its record, and who may do it. To add a type (accounts, key
 * dates…), add an adapter here; the engine, review file, Apply and Undo come
 * for free.
 *
 * Deliberately left out: prices, stock counts and costs. Prices are a
 * decision, not a data entry job, and stock and cost belong to Fishbowl and
 * Point B.
 */
export type ImportAdapter = {
  kind: ImportKind;
  noun: string;
  /** "Rep Directory" — where the records live, for messages. */
  home: string;
  href: (id: string) => string;
  canUse: (role: UserRole) => boolean;
  /** Said when they can't. */
  denied: string;
  fields: FieldDef[];
  matchBy: string[];
  /** Set when a line with no match may become a new record (needs this field). */
  createNeeds?: string;
  load: () => Promise<ExistingRecord[]>;
  update: (id: string, patch: Record<string, string>) => Promise<void>;
  create?: (values: Record<string, string>) => Promise<string>;
  remove?: (id: string) => Promise<void>;
};

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/* ------------------------------------------------------------------ */
/* Sales reps                                                         */
/* ------------------------------------------------------------------ */

const REP_COLS = "id, agency_code, agency, name, email, phone, address, city, state, zip, territory, samples";

function repRow(patch: Record<string, string>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(patch)) {
    if (k === "agency_code") row[k] = v === "" ? null : Number(v);
    else if (k === "email") row[k] = v.toLowerCase();
    else row[k] = v;
  }
  return row;
}

const reps: ImportAdapter = {
  kind: "reps",
  noun: "rep",
  home: "Rep Directory",
  href: (id) => `/sales-team/${id}`,
  canUse: (role) => canOpenPath(role, "/sales-team"),
  denied: "This account can't change the Rep Directory.",
  fields: [
    { key: "name", label: "Name", aliases: ["rep", "rep name", "sales rep", "full name", "contact", "contact name", "salesperson"] },
    { key: "agency", label: "Agency", aliases: ["agency name", "rep group", "group", "company"] },
    { key: "agency_code", label: "Agency code", aliases: ["code", "agency #", "agency number", "rep group code"], type: "number" },
    { key: "email", label: "Email", aliases: ["e-mail", "email address", "e-mail address"], type: "email" },
    { key: "phone", label: "Phone", aliases: ["phone number", "cell", "mobile", "telephone", "tel", "cell phone"] },
    { key: "address", label: "Street address", aliases: ["address", "street", "address 1", "address1", "address line 1", "mailing address", "street address 1"] },
    { key: "city", label: "City", aliases: ["town"] },
    { key: "state", label: "State", aliases: ["st", "province", "state/province"], type: "state" },
    { key: "zip", label: "Zip", aliases: ["zip code", "zipcode", "postal code", "postal", "postcode"], type: "zip" },
    { key: "territory", label: "Territory", aliases: ["region", "area", "coverage"] },
    { key: "samples", label: "Samples tier", aliases: ["samples", "sample tier", "tier"] },
  ],
  matchBy: ["name", "email"],
  createNeeds: "name",
  async load() {
    const { data, error } = await supabaseServer.from("sales_reps").select(REP_COLS).order("name").order("id").limit(5000);
    if (error) throw new Error(error.message);
    return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
      id: text(r.id),
      label: text(r.name),
      sub: text(r.agency) || undefined,
      values: Object.fromEntries(Object.entries(r).filter(([k]) => k !== "id").map(([k, v]) => [k, text(v)])),
    }));
  },
  async update(id, patch) {
    const { error } = await supabaseServer
      .from("sales_reps")
      .update({ ...repRow(patch), updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw new Error(error.message);
  },
  async create(values) {
    const { data, error } = await supabaseServer.from("sales_reps").insert(repRow(values)).select("id").single();
    if (error || !data) throw new Error(error?.message ?? "The rep could not be added.");
    return text((data as { id: string }).id);
  },
  async remove(id) {
    const { error } = await supabaseServer.from("sales_reps").delete().eq("id", id);
    if (error) throw new Error(error.message);
  },
};

/* ------------------------------------------------------------------ */
/* Products                                                           */
/* ------------------------------------------------------------------ */

/* Details on inventory_products, and the storefront copy on media_kit_products
   (the same two tables the product page saves to). */
const PRODUCT_COLS = ["subtitle", "infused_with", "barcode", "weight_oz", "country_of_origin", "hs_code", "category_path"] as const;
const COPY_COLS = ["short_description", "long_description", "benefits", "ingredients_text", "how_to_use"] as const;

async function pageAll(table: string, cols: string): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  // A stable order is required: paging without one silently drops rows.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseServer.from(table).select(cols).order("part").range(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as Record<string, unknown>[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

const products: ImportAdapter = {
  kind: "products",
  noun: "product",
  home: "Products",
  href: (id) => `/products/${encodeURIComponent(id)}`,
  canUse: (role) => canOpenPath(role, "/products") && canEditCatalog(role),
  denied: "This account can view products but not change them. Ask Blake or Brooke if something needs updating.",
  fields: [
    { key: "part", label: "Part number", aliases: ["part", "sku", "item", "item number", "item #", "part #", "product code", "item code", "part no"], matchOnly: true },
    { key: "display_name", label: "Product name", aliases: ["name", "product", "title", "description name", "item name"], matchOnly: true },
    { key: "barcode", label: "UPC / barcode", aliases: ["upc", "barcode", "gtin", "ean", "upc code"] },
    { key: "weight_oz", label: "Weight (oz)", aliases: ["weight", "weight oz", "ship weight", "shipping weight", "oz"], type: "number" },
    { key: "subtitle", label: "Subtitle", aliases: ["sub title", "tagline"] },
    { key: "infused_with", label: "Infused with", aliases: ["infused"] },
    { key: "category_path", label: "Category", aliases: ["category path", "product category"] },
    { key: "country_of_origin", label: "Country of origin", aliases: ["origin", "country", "made in"] },
    { key: "hs_code", label: "HS code", aliases: ["hs", "tariff code", "hts", "hts code", "harmonized code"] },
    { key: "short_description", label: "Short description", aliases: ["short desc", "summary", "short copy"] },
    { key: "long_description", label: "Long description", aliases: ["description", "long desc", "product description", "copy"] },
    { key: "benefits", label: "Benefits", aliases: ["key benefits", "features"] },
    { key: "ingredients_text", label: "Ingredients", aliases: ["ingredient list", "inci"] },
    { key: "how_to_use", label: "How to use", aliases: ["directions", "usage", "instructions", "how to"] },
  ],
  matchBy: ["part", "barcode", "display_name"],
  async load() {
    const [inv, copy] = await Promise.all([
      pageAll("inventory_products", ["part", "display_name", ...PRODUCT_COLS].join(", ")),
      pageAll("media_kit_products", ["part", ...COPY_COLS].join(", ")),
    ]);
    const copyBy = new Map(copy.map((c) => [text(c.part), c]));
    return inv.map((p) => {
      const part = text(p.part);
      const c = copyBy.get(part) ?? {};
      return {
        id: part,
        label: text(p.display_name) || part,
        sub: part,
        values: {
          part,
          display_name: text(p.display_name),
          ...Object.fromEntries(PRODUCT_COLS.map((k) => [k, text(p[k])])),
          ...Object.fromEntries(COPY_COLS.map((k) => [k, text((c as Record<string, unknown>)[k])])),
        },
      };
    });
  },
  async update(id, patch) {
    const inv: Record<string, unknown> = {};
    const copy: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) {
      if ((PRODUCT_COLS as readonly string[]).includes(k)) inv[k] = k === "weight_oz" ? (v === "" ? null : Number(v)) : v === "" ? null : v;
      else if ((COPY_COLS as readonly string[]).includes(k)) copy[k] = v === "" ? null : v;
    }
    if (Object.keys(inv).length) {
      const { error } = await supabaseServer.from("inventory_products").update(inv).eq("part", id);
      if (error) throw new Error(error.message);
    }
    if (Object.keys(copy).length) {
      const { error } = await supabaseServer
        .from("media_kit_products")
        .upsert({ part: id, ...copy, updated_at: new Date().toISOString() }, { onConflict: "part" });
      if (error) throw new Error(error.message);
    }
  },
};

export const IMPORT_ADAPTERS: Record<ImportKind, ImportAdapter> = { reps, products };

export const IMPORT_KINDS = Object.keys(IMPORT_ADAPTERS) as ImportKind[];

export function adapterFor(kind: unknown): ImportAdapter | null {
  return typeof kind === "string" && kind in IMPORT_ADAPTERS ? IMPORT_ADAPTERS[kind as ImportKind] : null;
}
