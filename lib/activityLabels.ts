/**
 * Plain words for the activity log (table activity_log): which part of FMG a
 * table belongs to, what one of its records is called, and how to show a
 * field and its value. No server imports: the page and the API both use it.
 */

export type ActivityRow = {
  id: number;
  at: string;
  actor_id: string;
  actor_name: string | null;
  via: "browser" | "server";
  table_name: string;
  record_id: string | null;
  label: string | null;
  action: "insert" | "update" | "delete";
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

/** table → [area, what one record is called] */
const TABLES: Record<string, [string, string]> = {
  inventory_products: ["Products", "product"],
  media_kit_products: ["Products", "product copy"],
  media_kit_assets: ["Products", "product photo"],
  fragrance_images: ["Products", "fragrance image"],
  fragrance_image_exclusions: ["Products", "fragrance image rule"],
  storefront_bundles: ["Products", "bundle item"],
  storefront_bundle_sets: ["Products", "bundle"],
  photo_share_assets: ["Products", "shared photo"],
  email_asset_meta: ["Products", "image details"],

  inventory_demand_overrides: ["Inventory", "demand override"],
  inventory_on_order_overrides: ["Inventory", "on-order override"],
  inventory_uploads: ["Inventory", "inventory upload"],
  purchasing_part_settings: ["Inventory", "ordering rule"],
  purchasing_vendor_settings: ["Inventory", "vendor rule"],
  stock_alerts: ["Inventory", "stock alert"],

  orders: ["Orders", "order"],
  holiday_prebook_requests: ["Orders", "prebook request"],
  support_resolutions: ["Orders", "chat resolution"],

  customer_activities: ["Customers", "customer note"],
  addresses: ["Customers", "address"],
  storefront_profiles: ["Customers", "shopper account"],
  contact_messages: ["Customers", "contact message"],
  support_conversations: ["Customers", "support chat"],
  product_reviews: ["Customers", "review"],
  storefront_feedback: ["Customers", "store feedback"],

  storefront_discounts: ["Discounts", "discount"],
  storefront_discount_codes: ["Discounts", "discount code"],
  promotions: ["Discounts", "promotion"],

  site_pages: ["Website", "site page"],
  site_page_versions: ["Website", "site page version"],
  site_widgets: ["Website", "site widget"],
  storefront_site_widgets: ["Website", "site widget"],
  blog_posts: ["Website", "blog post"],
  storefront_blog_posts: ["Website", "blog post"],
  brand_settings: ["Website", "brand settings"],
  portal_news: ["Website", "rep portal news"],

  email_templates: ["Email", "email template"],
  email_template_grades: ["Email", "template grade"],
  email_send_jobs: ["Email", "email send"],
  email_settings: ["Email", "email settings"],
  email_unsubscribes: ["Email", "unsubscribe"],
  automations: ["Email", "automation"],
  automation_steps: ["Email", "automation step"],
  automation_enrollments: ["Email", "automation enrollment"],
  workflow_enrollments: ["Email", "workflow enrollment"],
  newsletter_signups: ["Email", "newsletter sign-up"],
  newsletter_sends: ["Email", "newsletter send"],

  marketing_plans: ["Marketing", "marketing plan"],
  marketing_content: ["Marketing", "marketing item"],
  marketing_content_media: ["Marketing", "marketing media"],
  content_calendar: ["Marketing", "calendar item"],
  social_posts: ["Marketing", "social post"],
  social_media_posts: ["Marketing", "social post"],
  key_dates: ["Marketing", "key date"],
  competitors: ["Marketing", "competitor"],

  tasks: ["Team and tasks", "task"],
  profiles: ["Team and tasks", "team member"],
  sales_reps: ["Team and tasks", "sales rep"],
  rep_groups: ["Team and tasks", "rep group"],
  customer_agency: ["Team and tasks", "customer's agency"],
  custom_reports: ["Team and tasks", "report"],
  report_pins: ["Team and tasks", "pinned report"],
  quarterly_check_in_responses: ["Team and tasks", "check-in response"],

  coa_accounts: ["Accounting", "account"],
  amazon_settlements: ["Accounting", "Amazon settlement"],
  faire_payouts: ["Accounting", "Faire payout"],
  faire_journal_entries: ["Accounting", "Faire journal entry"],
  qbo_transition_tasks: ["Accounting", "QuickBooks task"],
  prime_cost_picks: ["Accounting", "cost account pick"],
  sales_uploads: ["Accounting", "sales upload"],

  app_settings: ["Settings", "setting"],
};

export const OTHER_AREA = "Everything else";

export const AREAS: string[] = [...new Set(Object.values(TABLES).map(([area]) => area)), OTHER_AREA];

export const areaOf = (table: string): string => TABLES[table]?.[0] ?? OTHER_AREA;

/** What one record of this table is called, e.g. "product". */
export const thingOf = (table: string): string => TABLES[table]?.[1] ?? table.replace(/_/g, " ");

/** The tables in an area; for "Everything else", the tables to leave OUT. */
export function tablesIn(area: string): { only?: string[]; except?: string[] } {
  if (area === OTHER_AREA) return { except: Object.keys(TABLES) };
  return { only: Object.keys(TABLES).filter((t) => TABLES[t][0] === area) };
}

const VERB: Record<ActivityRow["action"], string> = { insert: "Added", update: "Edited", delete: "Deleted" };

/** "Edited product", "Added task"… */
export const headline = (r: Pick<ActivityRow, "action" | "table_name">): string => `${VERB[r.action]} ${thingOf(r.table_name)}`;

const FIELD_WORDS: Record<string, string> = {
  msrp: "Retail price (MSRP)",
  wholesale_price: "Wholesale price",
  barcode: "Barcode",
  moq: "Minimum order",
  qty: "Quantity",
  sku: "SKU",
  url: "URL",
  seo_title: "SEO title",
  seo_description: "SEO description",
};

/** A column name in plain words: "case_pack" → "Case pack". */
export function fieldName(key: string): string {
  if (FIELD_WORDS[key]) return FIELD_WORDS[key];
  const words = key.replace(/_/g, " ").replace(/\bid\b/g, "ID").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const MONEY = /(price|msrp|cost|amount|total|subtotal|credit|refund)(_|$)/i;

/** A stored value as someone would read it. `max` cuts long text for the list. */
export function showValue(key: string, v: unknown, max = 0): string {
  if (v === null || v === undefined || v === "") return "empty";
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (typeof v === "number") {
    return MONEY.test(key) && !/cents|minor/i.test(key) ? v.toLocaleString("en-US", { style: "currency", currency: "USD" }) : v.toLocaleString("en-US", { maximumFractionDigits: 4 });
  }
  let s: string;
  if (typeof v === "string") {
    // Rich text from the editors: show the words, not the tags.
    s = /<\w[^>]*>/.test(v) ? v.replace(/<\s*(br|\/p|\/li|\/div)\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").trim() : v;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
      const d = new Date(s);
      if (!Number.isNaN(d.getTime())) s = d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
    }
  } else {
    s = JSON.stringify(v, null, max ? 0 : 2);
  }
  return max && s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}

/** Fields that say nothing to a reader when a record is added or deleted. */
const QUIET = new Set(["id", "created_at", "updated_at", "created_by", "updated_by", "user_id", "owner_id"]);

/** The fields of a change, in the order to show them: [key, old, new]. */
export function changedFields(r: Pick<ActivityRow, "action" | "before" | "after">): [string, unknown, unknown][] {
  if (r.action === "update") {
    return Object.keys(r.after ?? {}).map((k) => [k, r.before?.[k], r.after?.[k]]);
  }
  const row = (r.action === "insert" ? r.after : r.before) ?? {};
  return Object.keys(row)
    .filter((k) => !QUIET.has(k) && row[k] !== null && row[k] !== "")
    .map((k) => (r.action === "insert" ? [k, undefined, row[k]] : [k, row[k], undefined]));
}

/** One line for the list: "Retail price (MSRP): $12.00 → $13.00, and 2 more". */
export function changeSummary(r: Pick<ActivityRow, "action" | "before" | "after">): string {
  const fields = changedFields(r);
  if (r.action !== "update") return fields.length ? `${fields.length} ${fields.length === 1 ? "field" : "fields"}` : "";
  const [first, ...rest] = fields;
  if (!first) return "";
  const line = `${fieldName(first[0])}: ${showValue(first[0], first[1], 40)} → ${showValue(first[0], first[2], 40)}`;
  return rest.length ? `${line}, and ${rest.length} more` : line;
}
