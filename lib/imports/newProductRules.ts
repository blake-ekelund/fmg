import { composeDisplayName } from "@/components/products/copySheet";
import { checkDigitOk } from "@/lib/marketplacePushRules";
import type { ExistingRecord, FieldDef, Refine } from "./engine";

/**
 * Adding products, and copying one product's details onto another: the fields
 * and the rules, with no database in them (tested in
 * lib/__tests__/newProducts.test.ts). Used by Sage's imports, the Excel
 * template and the Duplicate button, so all three behave the same.
 *
 *  - A new product always starts unpublished.
 *  - A copy never brings the UPC, stock, cost, demand or reviews. Two products
 *    sharing a UPC is the mistake this must not make.
 *  - Onto a product that already exists, a copy fills blanks only, unless the
 *    person asked to replace. Its name, brand and type are never touched, and
 *    prices only while it is unpublished and has none.
 */

export const NEW_PRODUCT_FIELDS: FieldDef[] = [
  { key: "part", label: "Part number", aliases: ["part", "sku", "new sku", "new part", "item", "item number", "item #", "part #", "product code", "item code", "part no", "to"] },
  { key: "copy_from", label: "Copy from", aliases: ["copy from part", "copy of", "old sku", "old part", "source", "based on", "from"], control: true },
  { key: "copy_photos", label: "Copy photos", aliases: ["photos", "include photos"], type: "yesno", control: true },
  { key: "brand", label: "Brand", aliases: ["line"], options: ["NI", "Sassy"], synonyms: { naturalinspirations: "NI", natural: "NI" } },
  { key: "product_name", label: "Product name (Sassy)", aliases: ["product name", "name", "personality"] },
  { key: "product_form", label: "Form / format", aliases: ["form", "format", "product form", "product"] },
  { key: "is_tester", label: "Tester", aliases: ["is tester"], type: "yesno" },
  { key: "fragrance", label: "Fragrance", aliases: ["scent", "fragrance name"] },
  { key: "size", label: "Size", aliases: ["volume"] },
  { key: "barcode", label: "UPC", aliases: ["upc / barcode", "barcode", "gtin", "ean", "upc code", "new upc"] },
  { key: "msrp", label: "Retail price", aliases: ["msrp", "retail", "price", "d2c price"], type: "number" },
  { key: "wholesale_price", label: "Wholesale price", aliases: ["wholesale", "wholesale cost"], type: "number" },
  { key: "case_pack", label: "Case pack", aliases: ["case", "case qty", "units per case", "casepack"], type: "number" },
  { key: "moq", label: "Min. order", aliases: ["minimum order", "min order", "minimum"], type: "number" },
  { key: "weight_oz", label: "Weight (oz)", aliases: ["weight", "weight oz", "ship weight", "shipping weight"], type: "number" },
  { key: "lead_time_months", label: "Lead time (months)", aliases: ["lead time"], type: "number" },
  { key: "part_type", label: "Type", aliases: ["part type", "product type"] },
  { key: "collection", label: "Collection", aliases: [] },
  { key: "subtitle", label: "Subtitle", aliases: ["sub title", "tagline"] },
  { key: "infused_with", label: "Infused with", aliases: ["infused"] },
  { key: "category_path", label: "Category", aliases: ["category path", "product category"] },
  { key: "country_of_origin", label: "Country of origin", aliases: ["origin", "country", "made in"] },
  { key: "hs_code", label: "HS code", aliases: ["hs", "tariff code", "hts", "hts code"] },
  { key: "note_top", label: "Notes - Top", aliases: ["top notes", "top note"] },
  { key: "note_mid", label: "Notes - Mid", aliases: ["mid notes", "middle notes", "mid note"] },
  { key: "note_dry", label: "Notes - Dry", aliases: ["dry notes", "base notes", "dry note"] },
  { key: "short_description", label: "Short description", aliases: ["short desc", "summary"], type: "longtext" },
  { key: "long_description", label: "Long description", aliases: ["description", "long desc", "product description"], type: "longtext" },
  { key: "benefits", label: "Benefits", aliases: ["key benefits", "features"], type: "longtext" },
  { key: "ingredients_text", label: "Ingredients", aliases: ["ingredient list", "inci"], type: "longtext" },
  { key: "how_to_use", label: "How to use", aliases: ["directions", "usage", "instructions"], type: "longtext" },
  { key: "retailer_notes", label: "Retailer notes (internal)", aliases: ["retailer notes"], type: "longtext" },
  { key: "page_bg_color", label: "Background color", aliases: [] },
  { key: "page_text_color", label: "Body color", aliases: [] },
  { key: "page_heading_color", label: "Headline color", aliases: [] },
  { key: "page_accent_color", label: "Accent color", aliases: [] },
  { key: "page_button_color", label: "Button color", aliases: [] },
];

const LABEL = new Map(NEW_PRODUCT_FIELDS.map((f) => [f.key, f.label]));

/** Never carried over by a copy. */
const NEVER_COPIED = new Set(["part", "barcode", "copy_from", "copy_photos"]);
/** Belong to the scent, so they don't follow a copy onto a different one. */
const SCENT_FIELDS = ["collection", "note_top", "note_mid", "note_dry"];
/** Decided when the product is made; afterwards they change on its page. */
const IDENTITY = new Set(["brand", "product_name", "product_form", "is_tester", "part_type"]);
const PRICES = new Set(["msrp", "wholesale_price"]);
const WHOLE = new Set(["case_pack", "moq"]);
const COLORS = new Set(NEW_PRODUCT_FIELDS.filter((f) => f.key.endsWith("_color")).map((f) => f.key));

export const partKey = (s: string) => s.trim().toUpperCase();
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const scents = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

/** Everything a copy brings from `source`. */
export function copiedValues(source: Record<string, string>): Record<string, string> {
  return Object.fromEntries(NEW_PRODUCT_FIELDS.filter((f) => !NEVER_COPIED.has(f.key) && source[f.key]).map((f) => [f.key, source[f.key]]));
}

/** A UPC as stored, or why it can't be used. */
export function cleanUpc(raw: string): { value: string } | { problem: string } {
  if (/e\+?\d+$/i.test(raw.trim())) return { problem: `UPC "${raw}" was shortened by Excel. Format that column as Text and type the UPC again.` };
  const digits = raw.replace(/[\s-]/g, "");
  if (!/^\d{12}$/.test(digits)) return { problem: `UPC "${raw}" isn't 12 digits.` };
  if (!checkDigitOk(digits)) return { problem: `UPC "${raw}" has a wrong last digit, so one of its digits is mistyped.` };
  return { value: digits };
}

/** What stops these values being a product, whether new or being changed. */
function valueProblems(v: Record<string, string>): string[] {
  const out: string[] = [];
  for (const f of NEW_PRODUCT_FIELDS) {
    const val = v[f.key];
    if (!val) continue;
    if (f.type === "number") {
      const n = Number(val);
      if (!Number.isFinite(n) || n < 0) out.push(`${f.label} "${val}" isn't a valid number.`);
      else if (WHOLE.has(f.key) && !Number.isInteger(n)) out.push(`${f.label} must be a whole number.`);
    }
    if (COLORS.has(f.key) && !/^#[0-9a-f]{6}$/i.test(val)) out.push(`${f.label} "${val}" isn't a color code like #1A2B3C.`);
  }
  return out;
}

/**
 * The checks for one run over a file or form. Keeps track of the part numbers
 * and UPCs already used earlier in the same run.
 */
export function newProductRefiner(existing: ExistingRecord[], opts: { replace?: boolean } = {}): Refine {
  const byPart = new Map(existing.map((r) => [partKey(r.id), r]));
  const upcOwner = new Map<string, string>();
  for (const r of existing) {
    const u = (r.values.barcode ?? "").replace(/\D/g, "");
    if (u) upcOwner.set(u, r.id);
  }
  const known = new Map<string, Set<string>>();
  for (const r of existing) {
    const set = known.get(r.values.brand) ?? new Set<string>();
    scents(r.values.fragrance ?? "").forEach((s) => set.add(s.toLowerCase()));
    known.set(r.values.brand, set);
  }
  const seen = new Set<string>();

  return (typed, rec) => {
    const given = { ...typed };
    const notes: string[] = [];
    const part = rec?.id ?? (given.part ?? "").trim();
    if (!part) return { refuse: "This line has no part number." };
    const bare = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (rec && given.part && bare(given.part) !== bare(rec.id)) return { refuse: `${given.part} isn't ${rec.id}. Put the part number the line is really for.` };
    if (seen.has(partKey(part))) return { refuse: `${part} is in this list more than once. Only the first line is used.` };

    /* Where it copies from. */
    let source: ExistingRecord | null = null;
    if (given.copy_from) {
      source = byPart.get(partKey(given.copy_from)) ?? null;
      if (!source) return { refuse: `There is no product ${given.copy_from} to copy from.` };
      if (partKey(source.id) === partKey(part)) return { refuse: `${part} can't be copied from itself.` };
      given.copy_from = source.id;
    }

    /* The UPC: real, and nobody else's. */
    if (given.barcode) {
      const upc = cleanUpc(given.barcode);
      if ("problem" in upc) return { refuse: upc.problem };
      const owner = upcOwner.get(upc.value);
      if (owner && partKey(owner) !== partKey(part)) return { refuse: `UPC ${upc.value} already belongs to ${owner}.` };
      given.barcode = upc.value;
    }
    const bad = valueProblems(given);
    if (bad.length) return { refuse: bad.join(" ") };

    const done = (values: Record<string, string>) => {
      seen.add(partKey(part));
      if (values.barcode) upcOwner.set(values.barcode, part);
      return { values, notes };
    };

    /* Laying the copy under what was typed. */
    const copy = source ? copiedValues(source.values) : {};
    const scent = given.fragrance || rec?.values.fragrance || "";
    if (source && scent && !same(scent, source.values.fragrance ?? "")) {
      for (const k of [...SCENT_FIELDS, "fragrance"]) delete copy[k];
      notes.push(`${source.id} is ${source.values.fragrance || "another scent"}, not ${scent}: its collection and fragrance notes weren't copied. Check the descriptions and ingredients for the old scent.`);
    } else if (source && !scent && part.slice(-2) !== source.id.slice(-2)) {
      notes.push(`The last two digits differ from ${source.id}, which usually means a different fragrance. It will be copied as ${source.values.fragrance || "no fragrance"}; check that's right.`);
    }

    if (rec) {
      const on = !!rec.values.storefront_channel && rec.values.storefront_channel !== "off";
      const values: Record<string, string> = {};
      const left: string[] = [];
      for (const [k, v] of Object.entries(given)) {
        if (k === "part" || k === "copy_from") continue;
        if (k === "copy_photos") {
          if (v === "yes") notes.push("Photos are only copied onto a new product. Add them on this product's page.");
        } else if (IDENTITY.has(k) || (PRICES.has(k) && (on || rec.values[k]))) {
          if (!same(v, rec.values[k] ?? "") && !(PRICES.has(k) && Number(v) === Number(rec.values[k] || NaN))) left.push(LABEL.get(k)!.toLowerCase());
        } else values[k] = v;
      }
      if (left.length) notes.push(`${part} already exists, so its ${left.join(", ")} ${left.length === 1 ? "was" : "were"} left alone. Change ${left.length === 1 ? "it" : "them"} on its page.`);
      let held = 0;
      for (const [k, v] of Object.entries(copy)) {
        if (k in given || IDENTITY.has(k)) continue;
        if (PRICES.has(k)) {
          if (!on && !rec.values[k]) values[k] = v;
        } else if (!rec.values[k] || opts.replace) values[k] = v;
        else if (rec.values[k] !== v) held++;
      }
      if (held) notes.push(`${held} detail${held === 1 ? "" : "s"} already filled in ${held === 1 ? "was" : "were"} kept. Ask to replace if the copy should win.`);
      if (on && Object.keys(values).length) notes.push("This product is on sale, so shoppers see the change within about a minute.");
      return done(values);
    }

    /* A new product. */
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(part)) return { refuse: `"${part}" can't be a part number. Use letters, digits and dashes, with no spaces.` };
    const values: Record<string, string> = { ...copy, ...given, part };
    const lacking = ["brand", "product_form", ...(values.brand === "Sassy" ? ["product_name"] : [])].filter((k) => !values[k]);
    if (lacking.length) return { refuse: `${part} is new, so it needs ${lacking.map((k) => LABEL.get(k)!.toLowerCase()).join(" and ")}, or a product to copy from.` };
    if (values.brand !== "Sassy") delete values.product_name;
    if (!/^\d{3}-\d{2}-\d{2}$/.test(part)) notes.push(`${part} doesn't follow the usual 000-00-00 pattern.`);
    if (!values.barcode) notes.push("No UPC yet.");
    if (values.msrp && values.wholesale_price && Number(values.wholesale_price) >= Number(values.msrp)) notes.push("The wholesale price isn't below the retail price.");
    const odd = scents(given.fragrance ?? "").filter((s) => !known.get(values.brand)?.has(s.toLowerCase()));
    if (odd.length) notes.push(`"${odd.join(", ")}" isn't a fragrance used in ${values.brand} yet. Check the spelling.`);
    if (values.copy_photos === "yes" && !source) delete values.copy_photos;
    return done(values);
  };
}

const num = (v: string | undefined) => (v ? Number(v) : null);

/** Columns on inventory_products, from import values (only the keys given). */
export function inventoryColumns(values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const numbers = new Set(NEW_PRODUCT_FIELDS.filter((f) => f.type === "number").map((f) => f.key));
  for (const [k, v] of Object.entries(values)) {
    if (!LABEL.has(k) || k === "part" || k === "copy_from" || k === "copy_photos" || k.startsWith("note_") || COPY_KEYS.includes(k)) continue;
    if (k === "is_tester") out[k] = v === "yes";
    // These columns hold 0 / 1 / "" rather than null when there's nothing.
    else if (k === "lead_time_months") out[k] = num(v) ?? 0;
    else if (k === "moq") out[k] = num(v) ?? 1;
    else if (k === "fragrance" || k === "size") out[k] = v;
    else if (numbers.has(k)) out[k] = num(v);
    else out[k] = v || null;
  }
  return out;
}

export const COPY_KEYS = ["short_description", "long_description", "benefits", "ingredients_text", "how_to_use", "retailer_notes"];

/** The whole inventory_products row for a new product. Unpublished, no stock, cost or demand. */
export function newProductRow(values: Record<string, string>, now: string): Record<string, unknown> {
  const tester = values.is_tester === "yes";
  const notes = notesOf(values);
  return {
    cogs: 0,
    min_qty: 0,
    max_qty: 0,
    avg_monthly_demand: 0,
    is_forecasted: true,
    product_type: "FG",
    part_type: tester ? "Tester" : "FG",
    fragrance: "",
    size: "",
    lead_time_months: 0,
    ...inventoryColumns(values),
    storefront_channel: "off",
    part: values.part,
    display_name: composeDisplayName({ brand: values.brand, product_name: values.product_name, product_form: values.product_form, is_tester: tester }),
    metafields: Object.keys(notes).length ? { notes } : {},
    created_at: now,
    updated_at: now,
  };
}

export function notesOf(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries((["top", "mid", "dry"] as const).filter((k) => values[`note_${k}`]).map((k) => [k, values[`note_${k}`]]));
}

/** A product's two rows read as import values. */
export function productValues(inv: Record<string, unknown>, copy: Record<string, unknown> | undefined): Record<string, string> {
  const t = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const notes = ((inv.metafields as { notes?: Record<string, unknown> } | null)?.notes ?? {}) as Record<string, unknown>;
  const out: Record<string, string> = { storefront_channel: t(inv.storefront_channel) };
  for (const f of NEW_PRODUCT_FIELDS) {
    if (f.control) continue;
    if (f.key.startsWith("note_")) out[f.key] = t(notes[f.key.slice(5)]);
    else if (COPY_KEYS.includes(f.key)) out[f.key] = t(copy?.[f.key]);
    else if (f.key === "is_tester") out[f.key] = inv.is_tester === true ? "yes" : "no";
    else out[f.key] = t(inv[f.key]);
    // 0 means "not set" for these.
    if ((f.key === "lead_time_months" || PRICES.has(f.key)) && Number(out[f.key]) === 0) out[f.key] = "";
  }
  return out;
}
