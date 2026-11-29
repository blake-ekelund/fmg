import type { QuerySpec } from "@/lib/assistant/dataCatalog";
import type { ReportPeriod } from "./reportPeriod";
import type { Widget } from "./types";

/**
 * Ready-made reports — one click on the Reports page opens one as an unsaved
 * preview, built on the same datasets and house rules (lib/reports/rules.ts)
 * Sage follows. They are starting points, not fixed templates: once open, the
 * period, tiles and charts change like any other report.
 *
 * Each is checked by scripts/check-report-starters.ts (rules + a real run), so
 * a starter never opens to an error tile. Client-safe: plain data.
 *
 * Conventions the rules require:
 *   - Fishbowl sales read sales_by_product_month with typename = "Sale".
 *   - Storefront orders count paid orders only.
 *   - No date filters here: the report's ONE period (below) supplies them, the
 *     chart grain and every KPI's comparison.
 */

export type StarterIcon = "sales" | "accounts" | "orders" | "products" | "shoppers" | "email";

export type Starter = {
  key: string;
  title: string;
  /** One line on the card: what you'll see. */
  blurb: string;
  description: string;
  icon: StarterIcon;
  period: ReportPeriod;
  widgets: Omit<Widget, "id">[];
};

const SALE = { column: "typename", op: "eq", value: "Sale" } as const;
const PAID = { column: "payment_status", op: "eq", value: "paid" } as const;

const sales = (q: Omit<QuerySpec, "dataset" | "filters"> & { filters?: QuerySpec["filters"] }): QuerySpec => ({
  ...q,
  dataset: "sales_by_product_month",
  filters: [SALE, ...(q.filters ?? [])],
});
const orders = (q: Omit<QuerySpec, "dataset" | "filters"> & { filters?: QuerySpec["filters"] }): QuerySpec => ({
  ...q,
  dataset: "storefront_orders",
  filters: [PAID, ...(q.filters ?? [])],
});

const revenue = { fn: "sum", column: "revenue" } as const;
const units = { fn: "sum", column: "units_fulfilled" } as const;

export const STARTERS: Starter[] = [
  {
    key: "sales-overview",
    title: "Sales overview",
    blurb: "Revenue and units this year against last, by month, channel and brand.",
    description: "Fishbowl sales this year against last year: the headline numbers, the monthly trend by channel, the split by brand and the best-selling products.",
    icon: "sales",
    period: { preset: "ytd", compare: "last_year" },
    widgets: [
      { type: "kpi", title: "Revenue", format: "money", query: sales({ metrics: [revenue] }) },
      { type: "kpi", title: "Units sold", format: "number", query: sales({ metrics: [units] }) },
      { type: "kpi", title: "Wholesale revenue", format: "money", query: sales({ metrics: [revenue], filters: [{ column: "segment", op: "eq", value: "Wholesale" }] }) },
      { type: "kpi", title: "D2C revenue", format: "money", query: sales({ metrics: [revenue], filters: [{ column: "segment", op: "eq", value: "D2C" }] }) },
      { type: "chart", chart: "stacked_bar", size: "full", title: "Revenue by channel", format: "money", query: sales({ group_by: ["month:month", "segment"], metrics: [revenue] }) },
      { type: "chart", chart: "bar", size: "half", title: "Revenue by brand", format: "money", query: sales({ group_by: ["brand"], metrics: [revenue], order_by: "sum_revenue", descending: true, limit: 6 }) },
      { type: "chart", chart: "bar", size: "half", title: "Revenue by fragrance", format: "money", query: sales({ group_by: ["fragrance"], metrics: [revenue], order_by: "sum_revenue", descending: true, limit: 10 }) },
      {
        type: "table",
        title: "Best-selling products",
        format: "money",
        labels: { display_name: "Product", sum_revenue: "Revenue", sum_units_fulfilled: "Units" },
        query: sales({ group_by: ["display_name"], metrics: [revenue, units], order_by: "sum_revenue", descending: true, limit: 15 }),
      },
    ],
  },
  {
    key: "product-performance",
    title: "Product performance",
    blurb: "Which products and fragrances are selling, month by month.",
    description: "Units and revenue by product over the last 12 full months: the trend by brand, the top fragrances, and each product's month-by-month sales.",
    icon: "products",
    period: { preset: "last_12m", compare: "last_year" },
    widgets: [
      { type: "kpi", title: "Units sold", format: "number", query: sales({ metrics: [units] }) },
      { type: "kpi", title: "Revenue", format: "money", query: sales({ metrics: [revenue] }) },
      { type: "chart", chart: "line", size: "full", title: "Units by brand", format: "number", query: sales({ group_by: ["month:month", "brand"], metrics: [units] }) },
      { type: "chart", chart: "bar", size: "half", title: "Units by fragrance", format: "number", query: sales({ group_by: ["fragrance"], metrics: [units], order_by: "sum_units_fulfilled", descending: true, limit: 12 }) },
      { type: "chart", chart: "bar", size: "half", title: "Units by channel", format: "number", query: sales({ group_by: ["segment"], metrics: [units], order_by: "sum_units_fulfilled", descending: true, limit: 6 }) },
      {
        type: "table",
        title: "Products ranked by units",
        labels: { display_name: "Product", sum_units_fulfilled: "Units", sum_revenue: "Revenue" },
        query: sales({ group_by: ["display_name"], metrics: [units, revenue], order_by: "sum_units_fulfilled", descending: true, limit: 25 }),
      },
    ],
  },
  {
    key: "wholesale-accounts",
    title: "Wholesale accounts",
    blurb: "Your biggest accounts, where they are, who reps them, and who has gone quiet.",
    description: "Wholesale customers as they stand today: this year's sales by state and by rep, the biggest accounts, and large accounts that have not ordered in six months.",
    icon: "accounts",
    period: { preset: "ytd", compare: "none" },
    widgets: [
      { type: "kpi", title: "Wholesale accounts", format: "number", query: { dataset: "wholesale_customers", metrics: [{ fn: "count" }] } },
      { type: "kpi", title: "Sales this year", format: "money", query: { dataset: "wholesale_customers", metrics: [{ fn: "sum", column: "sales_2026" }] } },
      { type: "kpi", title: "Sales last year", format: "money", query: { dataset: "wholesale_customers", metrics: [{ fn: "sum", column: "sales_2025" }] } },
      { type: "kpi", title: "Average order", format: "money", query: { dataset: "wholesale_customers", metrics: [{ fn: "avg", column: "lifetime_aov" }] } },
      {
        type: "chart", chart: "bar", size: "half", title: "Sales this year by state", format: "money",
        labels: { bill_to_state: "State", sum_sales_2026: "Sales this year" },
        query: { dataset: "wholesale_customers", group_by: ["bill_to_state"], metrics: [{ fn: "sum", column: "sales_2026" }], order_by: "sum_sales_2026", descending: true, limit: 10 },
      },
      {
        type: "chart", chart: "bar", size: "half", title: "Sales this year by rep", format: "money",
        labels: { rep_name: "Rep", sum_sales_2026: "Sales this year" },
        query: { dataset: "wholesale_customers", group_by: ["rep_name"], metrics: [{ fn: "sum", column: "sales_2026" }], order_by: "sum_sales_2026", descending: true, limit: 10 },
      },
      {
        type: "table", title: "Biggest accounts this year",
        labels: { name: "Account", bill_to_state: "State", rep_name: "Rep", last_order_date: "Last order", sales_2025: "Last year", sales_2026: "This year" },
        query: { dataset: "wholesale_customers", columns: ["name", "bill_to_state", "rep_name", "last_order_date", "sales_2025", "sales_2026"], order_by: "sales_2026", descending: true, limit: 25 },
      },
      {
        type: "table", title: "Big accounts gone quiet", note: "No order in the last 6 months, biggest lifetime sales first.",
        labels: { name: "Account", bill_to_state: "State", rep_name: "Rep", last_order_date: "Last order", lifetime_revenue: "Lifetime sales" },
        query: {
          dataset: "wholesale_customers",
          columns: ["name", "bill_to_state", "rep_name", "last_order_date", "lifetime_revenue"],
          filters: [{ column: "last_order_date", op: "lt", value: "@today-180d" }],
          order_by: "lifetime_revenue", descending: true, limit: 25,
        },
      },
    ],
  },
  {
    key: "storefront-orders",
    title: "Storefront and marketplace orders",
    blurb: "Orders from Sassy, NI, Faire and MarketTime, and what still needs entering in Fishbowl.",
    description: "Paid orders from the two storefronts, Faire and MarketTime over the last 30 days: how many, how much, where they came from, and the ones still to enter in Fishbowl.",
    icon: "orders",
    period: { preset: "last_30", compare: "prior" },
    widgets: [
      { type: "kpi", title: "Orders", format: "number", query: orders({ metrics: [{ fn: "count" }] }) },
      { type: "kpi", title: "Order revenue", format: "money", query: orders({ metrics: [{ fn: "sum", column: "total" }] }) },
      { type: "kpi", title: "Average order", format: "money", query: orders({ metrics: [{ fn: "avg", column: "total" }] }) },
      { type: "chart", chart: "stacked_bar", size: "full", title: "Order revenue by source", format: "money", query: orders({ group_by: ["created_at:day", "source"], metrics: [{ fn: "sum", column: "total" }] }) },
      { type: "chart", chart: "bar", size: "half", title: "Orders by source", format: "number", query: orders({ group_by: ["source"], metrics: [{ fn: "count" }], order_by: "count", descending: true, limit: 6 }) },
      { type: "chart", chart: "bar", size: "half", title: "Order revenue by channel", format: "money", query: orders({ group_by: ["channel"], metrics: [{ fn: "sum", column: "total" }], order_by: "sum_total", descending: true, limit: 6 }) },
      {
        type: "table", title: "Still to enter in Fishbowl",
        labels: { number: "Order", created_at: "Placed", source: "Source", business_name: "Business", contact_name: "Contact", total: "Total" },
        query: orders({
          columns: ["number", "created_at", "source", "business_name", "contact_name", "total"],
          filters: [{ column: "fishbowl_entered_at", op: "is_null" }],
          order_by: "created_at", descending: true, limit: 25,
        }),
      },
    ],
  },
  {
    key: "d2c-shoppers",
    title: "D2C shoppers",
    blurb: "Who buys direct, where they are, and your best repeat customers.",
    description: "Direct-to-consumer customers as they stand today: how many, what they spend, where they live, the best customers and the newest ones.",
    icon: "shoppers",
    period: { preset: "ytd", compare: "none" },
    widgets: [
      { type: "kpi", title: "D2C customers", format: "number", query: { dataset: "d2c_customers", metrics: [{ fn: "count" }] } },
      { type: "kpi", title: "Sales this year", format: "money", query: { dataset: "d2c_customers", metrics: [{ fn: "sum", column: "sales_2026" }] } },
      { type: "kpi", title: "Sales last year", format: "money", query: { dataset: "d2c_customers", metrics: [{ fn: "sum", column: "sales_2025" }] } },
      { type: "kpi", title: "Average order", format: "money", query: { dataset: "d2c_customers", metrics: [{ fn: "avg", column: "lifetime_aov" }] } },
      {
        type: "chart", chart: "bar", size: "full", title: "Customers by state", format: "number",
        labels: { bill_to_state: "State", count: "Customers" },
        query: { dataset: "d2c_customers", group_by: ["bill_to_state"], metrics: [{ fn: "count" }], order_by: "count", descending: true, limit: 12 },
      },
      {
        type: "table", size: "half", title: "Best customers",
        labels: { name: "Customer", bill_to_state: "State", lifetime_orders: "Orders", lifetime_revenue: "Lifetime sales", last_order_date: "Last order" },
        query: { dataset: "d2c_customers", columns: ["name", "bill_to_state", "lifetime_orders", "lifetime_revenue", "last_order_date"], order_by: "lifetime_revenue", descending: true, limit: 20 },
      },
      {
        type: "table", size: "half", title: "Newest customers",
        labels: { name: "Customer", bill_to_state: "State", first_order_date: "First order", lifetime_revenue: "Spent so far" },
        query: { dataset: "d2c_customers", columns: ["name", "bill_to_state", "first_order_date", "lifetime_revenue"], order_by: "first_order_date", descending: true, limit: 20 },
      },
    ],
  },
  {
    key: "email-blasts",
    title: "Email blasts",
    blurb: "What you sent, how many it reached, and anything that failed.",
    description: "Email blasts over the last 90 days: how many were sent and delivered, the weekly volume by brand, and each send with its counts.",
    icon: "email",
    period: { preset: "last_90", compare: "prior" },
    widgets: [
      { type: "kpi", title: "Blasts sent", format: "number", query: { dataset: "email_campaigns", metrics: [{ fn: "count" }] } },
      { type: "kpi", title: "Emails delivered", format: "number", query: { dataset: "email_campaigns", metrics: [{ fn: "sum", column: "sent_count" }] } },
      { type: "kpi", title: "Emails failed", format: "number", query: { dataset: "email_campaigns", metrics: [{ fn: "sum", column: "failed_count" }] } },
      { type: "chart", chart: "stacked_bar", size: "full", title: "Emails delivered by brand", format: "number", query: { dataset: "email_campaigns", group_by: ["created_at:week", "brand"], metrics: [{ fn: "sum", column: "sent_count" }] } },
      {
        type: "table", title: "Recent blasts",
        labels: { subject_template: "Subject", brand: "Brand", status: "Status", target_count: "Targeted", sent_count: "Delivered", failed_count: "Failed", created_at: "Sent" },
        query: { dataset: "email_campaigns", columns: ["created_at", "subject_template", "brand", "status", "target_count", "sent_count", "failed_count"], order_by: "created_at", descending: true, limit: 25 },
      },
    ],
  },
];

export const starterByKey = (key: string): Starter | undefined => STARTERS.find((s) => s.key === key);
