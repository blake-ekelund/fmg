import { supabaseServer } from "@/lib/supabaseServer";
import { canEditCatalog } from "@/lib/catalogAccess";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { KEY_DATE_SECTIONS, LEAD_UNITS, fmgToday, type KeyDateRule } from "@/lib/keyDates";
import { deleteRule, listKeyDates, loadKeyDates, saveRule } from "@/lib/keyDatesStore";
import { monthDayText, parseMonthDay, type ExistingRecord, type FieldDef, type ImportKind, type RecordBackup } from "./engine";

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
  /** Other fields a new record can't be made without. */
  createRequires?: string[];
  /** Changes that follow from what the file says (see PlanInput.implied). */
  implied?: (given: Record<string, string>, rec: ExistingRecord | null) => Record<string, string>;
  /** One line for Sage about what this type is and isn't. */
  about: string;
  load: () => Promise<ExistingRecord[]>;
  /** Every column of these records, from every table an import of this kind writes to. Read before Apply changes anything. */
  backup: (ids: string[]) => Promise<Map<string, RecordBackup>>;
  /** A backup copy read as this type's fields, so a restore can write it back with update(). */
  valuesOf: (copy: RecordBackup) => Record<string, string>;
  update: (id: string, patch: Record<string, string>) => Promise<void>;
  create?: (values: Record<string, string>) => Promise<string>;
  remove?: (id: string) => Promise<void>;
};

const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** Whole rows (every column) of one table, added to `into` under each record's id. */
async function backupRows(into: Map<string, RecordBackup>, table: string, key: string, ids: string[]): Promise<void> {
  // In chunks: a long list of ids in one request overruns the URL length.
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await supabaseServer.from(table).select("*").in(key, ids.slice(i, i + 100));
    if (error) throw new Error(error.message);
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const id = text(row[key]);
      into.set(id, { ...(into.get(id) ?? {}), [table]: row });
    }
  }
}

async function backupOf(ids: string[], tables: [table: string, key: string][]): Promise<Map<string, RecordBackup>> {
  const out = new Map<string, RecordBackup>();
  for (const [table, key] of tables) await backupRows(out, table, key, ids);
  return out;
}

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
  about: "Outside sales reps in the Rep Directory. Can add new reps.",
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
  backup: (ids) => backupOf(ids, [["sales_reps", "id"]]),
  valuesOf: (copy) => Object.fromEntries(REP_COLS.split(", ").filter((k) => k !== "id").map((k) => [k, text(copy.sales_reps?.[k])])),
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
  about: "Product details and storefront copy. No prices, stock or costs; can't add products.",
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
  backup: (ids) => backupOf(ids, [["inventory_products", "part"], ["media_kit_products", "part"]]),
  valuesOf: (copy) => ({
    ...Object.fromEntries(PRODUCT_COLS.map((k) => [k, text(copy.inventory_products?.[k])])),
    ...Object.fromEntries(COPY_COLS.map((k) => [k, text(copy.media_kit_products?.[k])])),
  }),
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

/* ------------------------------------------------------------------ */
/* Storefront accounts                                                */
/* ------------------------------------------------------------------ */

/* The three things staff type onto an account on Storefront Accounts. Who the
   account is, whether it's approved, its payment terms and its Fishbowl link
   are decisions made on the page, never from a file. */
const ACCOUNT_COLS = ["sales_rep", "rep_group", "account_number"] as const;

const accounts: ImportAdapter = {
  kind: "accounts",
  about:
    "Sassy and NI storefront accounts (the Storefront Accounts page): assign rep, rep group and Fishbowl account number. Can't approve, deny, change terms or add accounts. These are NOT Fishbowl customers, which can't be changed from the portal.",
  noun: "account",
  home: "Storefront Accounts",
  href: () => "/storefronts/accounts",
  canUse: (role) => canOpenPath(role, "/storefronts/accounts"),
  denied: "This account can't change Storefront Accounts.",
  fields: [
    { key: "email", label: "Email", aliases: ["e-mail", "email address", "login", "login email"], type: "email", matchOnly: true },
    { key: "business_name", label: "Business name", aliases: ["business", "company", "store", "store name", "account", "account name", "customer", "customer name"], matchOnly: true },
    { key: "contact_name", label: "Contact name", aliases: ["contact", "name", "buyer"], matchOnly: true },
    { key: "sales_rep", label: "Rep", aliases: ["sales rep", "salesperson", "rep name", "salesman"] },
    { key: "rep_group", label: "Rep group", aliases: ["agency", "group", "rep agency"] },
    { key: "account_number", label: "Fishbowl account number", aliases: ["account number", "account #", "acct #", "acct", "fishbowl account", "customer number", "customer #"] },
  ],
  matchBy: ["email", "business_name", "contact_name"],
  async load() {
    const { data, error } = await supabaseServer
      .from("storefront_profiles")
      .select(["id", "email", "business_name", "contact_name", "role", "signup_store", ...ACCOUNT_COLS].join(", "))
      .order("created_at")
      .order("id")
      .limit(10000);
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
      id: text(r.id),
      label: text(r.business_name) || text(r.contact_name) || text(r.email),
      sub: [text(r.email), text(r.role) === "retail" ? "D2C" : text(r.role), text(r.signup_store)].filter(Boolean).join(" · "),
      values: {
        email: text(r.email),
        business_name: text(r.business_name),
        contact_name: text(r.contact_name),
        ...Object.fromEntries(ACCOUNT_COLS.map((k) => [k, text(r[k])])),
      },
    }));
  },
  backup: (ids) => backupOf(ids, [["storefront_profiles", "id"]]),
  valuesOf: (copy) => Object.fromEntries(ACCOUNT_COLS.map((k) => [k, text(copy.storefront_profiles?.[k])])),
  async update(id, patch) {
    const row = Object.fromEntries(Object.entries(patch).filter(([k]) => (ACCOUNT_COLS as readonly string[]).includes(k)).map(([k, v]) => [k, v === "" ? null : v]));
    if (!Object.keys(row).length) return;
    const { error } = await supabaseServer.from("storefront_profiles").update(row).eq("id", id);
    if (error) throw new Error(error.message);
  },
};

/* ------------------------------------------------------------------ */
/* Key dates                                                          */
/* ------------------------------------------------------------------ */

const yesNo = (v: boolean) => (v ? "yes" : "no");

function keyDateValues(r: KeyDateRule): Record<string, string> {
  return {
    name: r.name,
    section: r.section,
    kind: r.kind,
    date: monthDayText(r.month, r.day),
    confirmed: yesNo(!r.tentative),
    holiday: r.holiday ?? "",
    owner: r.owner ?? "",
    ready_days: String(r.ready_days),
    lead_amount: String(r.lead_amount),
    lead_unit: r.lead_unit,
    checklist: r.checklist.join("; "),
    notes: r.notes ?? "",
  };
}

/** Import values laid over a rule, as the body saveRule expects. */
function keyDateBody(base: Partial<KeyDateRule>, patch: Record<string, string>): Record<string, unknown> {
  const body: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "date") {
      const d = parseMonthDay(v);
      if (!d) throw new Error(`"${v}" isn't a date`);
      body.month = d.month;
      body.day = d.day;
    } else if (k === "confirmed") body.tentative = v !== "yes";
    else if (k === "holiday") body.holiday = v || null;
    else if (k === "checklist") body.checklist = v.split(/\s*[;\n]\s*/).filter(Boolean);
    else if (k === "ready_days" || k === "lead_amount") body[k] = Number(v) || 0;
    else body[k] = v;
  }
  return body;
}

const keyDates: ImportAdapter = {
  kind: "key_dates",
  about:
    "The company's yearly key dates (Key Dates page): name, date, section, owner, lead times, checklist, notes. A date repeats every year, so a year in the file is dropped. Some key dates follow a moving holiday (Mother's Day, Black Friday): giving one a different day turns it into a fixed date, which the review shows as 'Follows a moving holiday' being cleared, so point that out and ask before they apply. Can add new key dates (needs a name and a date). Owners and admins only.",
  noun: "key date",
  home: "Key Dates",
  href: () => "/key-dates",
  // Same rule as the page: everyone can read key dates, owners and admins change them.
  canUse: (role) => role === "owner" || role === "admin",
  denied: "Only an owner or admin can change key dates.",
  fields: [
    { key: "name", label: "Name", aliases: ["key date", "event", "deadline", "title", "what", "milestone", "show", "show name"] },
    { key: "date", label: "Date", aliases: ["day", "when", "due", "due date", "event date", "show date", "start date", "deadline date"], type: "monthday" },
    { key: "confirmed", label: "Date confirmed", aliases: ["confirmed", "final", "date final"], type: "yesno" },
    { key: "section", label: "Section", aliases: ["category", "group", "type of date"], options: KEY_DATE_SECTIONS },
    { key: "kind", label: "Kind", aliases: ["deadline or event"], options: ["deadline", "event"] },
    { key: "owner", label: "Owner", aliases: ["who", "assigned to", "responsible", "person", "lead"] },
    { key: "ready_days", label: "Ready days before", aliases: ["ready days", "ready by days", "days before"], type: "number" },
    { key: "lead_amount", label: "Lead time", aliases: ["lead", "lead amount", "time needed"], type: "number" },
    { key: "lead_unit", label: "Lead time unit", aliases: ["lead unit", "unit"], options: LEAD_UNITS },
    { key: "checklist", label: "Checklist", aliases: ["tasks", "to do", "steps"] },
    { key: "notes", label: "Notes", aliases: ["note", "details", "comments", "description"] },
    // Not a column anyone sends: it only shows up as a follow-on change (below).
    { key: "holiday", label: "Follows a moving holiday", aliases: [] },
  ],
  matchBy: ["name"],
  createNeeds: "name",
  createRequires: ["date"],
  /* Typing a date onto a key date means that date is now known: it stops
     being a placeholder, and stops following a moving holiday. Both show in
     the review file and both are undone with the import. */
  implied(given, rec) {
    if (!given.date) return {};
    const out: Record<string, string> = {};
    if (!rec || rec.values.confirmed === "no") out.confirmed = "yes";
    if (rec?.values.holiday && rec.values.date !== given.date) out.holiday = "";
    return out;
  },
  async load() {
    const views = await listKeyDates();
    if (!views) throw new Error("Key Dates isn't set up yet.");
    return views.map((r) => {
      const values = keyDateValues(r);
      // A key date that follows a moving holiday (Mother's Day) is shown with
      // the real day it next falls on, so a file that repeats that day changes
      // nothing, and only a different day turns it into a fixed date.
      const real = r.holiday ? parseMonthDay((r.current ?? r.next)?.day ?? "") : null;
      if (real) values.date = monthDayText(real.month, real.day);
      return { id: r.id, label: r.name, sub: `${r.section} · ${values.date}`, values };
    });
  },
  backup: (ids) => backupOf(ids, [["key_dates", "id"]]),
  // The stored month and day, not the day a moving holiday next falls on.
  valuesOf: (copy) => {
    const row = copy.key_dates ?? {};
    return keyDateValues({ ...row, checklist: Array.isArray(row.checklist) ? row.checklist : [] } as unknown as KeyDateRule);
  },
  async update(id, patch) {
    const rule = (await loadKeyDates())?.rules.find((r) => r.id === id);
    if (!rule) throw new Error("it no longer exists");
    await saveRule(id, keyDateBody(rule, patch));
  },
  async create(values) {
    const before = new Set(((await loadKeyDates())?.rules ?? []).map((r) => r.id));
    await saveRule(null, keyDateBody({ section: "Other", kind: "deadline", repeats: true, first_year: Number(fmgToday().slice(0, 4)), lead_unit: "days" }, values));
    const made = ((await loadKeyDates())?.rules ?? []).find((r) => !before.has(r.id));
    if (!made) throw new Error("The key date was saved but could not be found again.");
    return made.id;
  },
  async remove(id) {
    await deleteRule(id);
  },
};

export const IMPORT_ADAPTERS: Record<ImportKind, ImportAdapter> = { reps, products, accounts, key_dates: keyDates };

export const IMPORT_KINDS = Object.keys(IMPORT_ADAPTERS) as ImportKind[];

export function adapterFor(kind: unknown): ImportAdapter | null {
  return typeof kind === "string" && kind in IMPORT_ADAPTERS ? IMPORT_ADAPTERS[kind as ImportKind] : null;
}
