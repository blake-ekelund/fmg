import { supabaseServer } from "@/lib/supabaseServer";
import { keyDatesForPlanning } from "@/lib/keyDatesStore";

/**
 * The monthly marketing plan (/marketing/plan).
 *
 * Sage plans a month with a team member: she first reads what the business
 * already knows (key dates, who is current / at risk / churned, what sells in
 * that month, what is already scheduled), asks a few questions, and saves a
 * plan in four parts — email, blog, social, website. An owner or admin
 * approves it; the items are then built as drafts and ticked off.
 *
 * Server-only (service-role reads and writes). The page, the dashboard card
 * and Sage's tools all go through this file.
 */

/* ─── Types ─── */

export const PLAN_KINDS = ["email", "blog", "social", "website"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

export const PLAN_KIND_LABEL: Record<PlanKind, string> = {
  email: "Email campaigns",
  blog: "Blog posts",
  social: "Social posts",
  website: "Website changes",
};

/** Who an email campaign is for. Same buckets as the Customers pages. */
export const PLAN_AUDIENCES = ["current", "at_risk", "churned", "everyone"] as const;
export type PlanAudience = (typeof PLAN_AUDIENCES)[number];

export const PLAN_ITEM_STATUSES = ["planned", "drafted", "done", "skipped"] as const;
export type PlanItemStatus = (typeof PLAN_ITEM_STATUSES)[number];

export type PlanItem = {
  id: string;
  kind: PlanKind;
  title: string;
  /** What it says or does, and why — one or two sentences. */
  detail: string;
  /** YYYY-MM-DD it sends, publishes or goes live; null = any time that month. */
  date: string | null;
  brand: "NI" | "Sassy" | "both" | null;
  /** Email only: which customers it goes to. */
  audience: PlanAudience | null;
  /** Wholesale buyers, D2C shoppers, or both. */
  channel: "wholesale" | "d2c" | "both" | null;
  status: PlanItemStatus;
  /** Where the draft built for this item lives, once there is one. */
  link: string | null;
};

export type MarketingPlan = {
  id: string;
  /** YYYY-MM-01 */
  month: string;
  status: "draft" | "approved";
  goal: string | null;
  summary: string | null;
  items: PlanItem[];
  created_by_name: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
};

/* ─── Months ─── */

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** "YYYY-MM-01" for a month given as YYYY-MM, YYYY-MM-DD, "this" or "next" (default next). */
export function monthKey(input?: string | null, now = new Date()): string {
  const m = (input ?? "").trim().toLowerCase();
  const match = m.match(/^(\d{4})-(\d{2})/);
  if (match && Number(match[2]) >= 1 && Number(match[2]) <= 12) return `${match[1]}-${match[2]}-01`;
  const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() + (m === "this" ? 0 : 1), 1));
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

/** "December 2026" */
export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
}

function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return iso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());
}

/* ─── Key dates ─── */

export type KeyDate = { date: string; name: string; note?: string };

/** The nth (1-based) given weekday (0 = Sunday) of a month; n = -1 for the last. */
function nthWeekday(y: number, m: number, weekday: number, n: number): number {
  if (n > 0) {
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
  }
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = new Date(Date.UTC(y, m - 1, days)).getUTCDay();
  return days - ((last - weekday + 7) % 7);
}

/** Easter Sunday (Gregorian), as [month, day]. */
function easter(y: number): [number, number] {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  return [month, ((h + l - 7 * m + 114) % 31) + 1];
}

/** US retail and gifting dates for one year. Dates only — no carrier or sale facts. */
function keyDatesForYear(y: number): KeyDate[] {
  const thanksgiving = nthWeekday(y, 11, 4, 4);
  const after = (days: number) => {
    const d = new Date(Date.UTC(y, 10, thanksgiving + days));
    return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  };
  const [em, ed] = easter(y);
  return [
    { date: iso(y, 1, 1), name: "New Year's Day", note: "Fresh starts, self-care resolutions" },
    { date: iso(y, 2, 13), name: "Galentine's Day" },
    { date: iso(y, 2, 14), name: "Valentine's Day", note: "Gifting; order-by date about a week earlier" },
    { date: iso(y, 3, 8), name: "International Women's Day" },
    { date: iso(y, 3, 17), name: "St. Patrick's Day" },
    { date: iso(y, 3, 20), name: "First day of spring" },
    { date: iso(y, em, ed), name: "Easter" },
    { date: iso(y, 4, 22), name: "Earth Day", note: "Clean ingredients, packaging" },
    { date: iso(y, 5, nthWeekday(y, 5, 2, 1)), name: "Teacher Appreciation Day" },
    { date: iso(y, 5, 6), name: "Nurses Week begins" },
    { date: iso(y, 5, nthWeekday(y, 5, 0, 2)), name: "Mother's Day", note: "The biggest spring gifting date" },
    { date: iso(y, 5, nthWeekday(y, 5, 1, -1)), name: "Memorial Day" },
    { date: iso(y, 6, nthWeekday(y, 6, 0, 3)), name: "Father's Day" },
    { date: iso(y, 6, 21), name: "First day of summer" },
    { date: iso(y, 7, 4), name: "Independence Day" },
    { date: iso(y, 7, 24), name: "International Self-Care Day" },
    { date: iso(y, 8, 1), name: "Back-to-school season begins" },
    { date: iso(y, 9, nthWeekday(y, 9, 1, 1)), name: "Labor Day" },
    { date: iso(y, 9, 22), name: "First day of fall" },
    { date: iso(y, 10, 1), name: "Holiday shopping starts for early gift buyers" },
    { date: iso(y, 10, 31), name: "Halloween" },
    { date: iso(y, 11, 13), name: "World Kindness Day" },
    { date: iso(y, 11, thanksgiving), name: "Thanksgiving" },
    { date: after(1), name: "Black Friday" },
    { date: after(2), name: "Small Business Saturday" },
    { date: after(4), name: "Cyber Monday" },
    { date: after(5), name: "Giving Tuesday" },
    { date: iso(y, 12, nthWeekday(y, 12, 1, 2)), name: "Green Monday", note: "Last big online shopping day before Christmas" },
    { date: iso(y, 12, 15), name: "Last week to order for Christmas delivery", note: "Confirm the real cutoff with the carrier before promising a date" },
    { date: iso(y, 12, 21), name: "First day of winter" },
    { date: iso(y, 12, 24), name: "Christmas Eve" },
    { date: iso(y, 12, 25), name: "Christmas Day" },
    { date: iso(y, 12, 26), name: "Gift-card and self-gifting week begins" },
    { date: iso(y, 12, 31), name: "New Year's Eve" },
  ];
}

/** Key dates from `from` to `to` (YYYY-MM-DD, inclusive), in order. */
export function keyDatesBetween(from: string, to: string): KeyDate[] {
  const years = new Set([Number(from.slice(0, 4)), Number(to.slice(0, 4))]);
  return [...years]
    .flatMap(keyDatesForYear)
    .filter((k) => k.date >= from && k.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/* ─── The homework: what Sage reads before planning ─── */

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const num = (v: unknown) => (typeof v === "number" ? v : Number(v) || 0);

/** A query that must never sink the whole context: errors become a note. */
async function safe<T>(label: string, notes: string[], run: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await run();
  } catch (e) {
    notes.push(`${label} could not be read (${e instanceof Error ? e.message : "error"}).`);
    return fallback;
  }
}

/** A head-only count: how many rows of `table` have last_order_date in [from, before). */
async function countByLastOrder(table: string, range: { from?: string; before?: string }): Promise<number> {
  let q = supabaseServer.from(table).select("*", { count: "exact", head: true });
  if (range.from) q = q.gte("last_order_date", range.from);
  if (range.before) q = q.lt("last_order_date", range.before);
  const { count: n, error } = await q;
  if (error) throw new Error(error.message);
  return n ?? 0;
}

/** Current / at risk / churned for one channel — the Customers pages' buckets. */
async function customerHealth(table: "customer_summary" | "d2c_customer_summary") {
  const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
  const [current, atRisk, churned] = await Promise.all([
    countByLastOrder(table, { from: day(180) }),
    countByLastOrder(table, { from: day(365), before: day(180) }),
    countByLastOrder(table, { before: day(365) }),
  ]);
  return { current, at_risk: atRisk, churned };
}

/** Top products by revenue for one month, per brand (Fishbowl product sales). */
async function topSellers(month: string, perBrand = 6) {
  const { data, error } = await supabaseServer
    .from("sales_by_product_month_mat")
    .select("display_name, brand, segment, revenue, units_fulfilled")
    .eq("month", month)
    .eq("typename", "Sale")
    .order("revenue", { ascending: false })
    .limit(1500);
  if (error) throw new Error(error.message);
  const by = new Map<string, { product: string; brand: string; revenue: number; units: number }>();
  for (const r of (data ?? []) as Row[]) {
    const product = str(r.display_name);
    const brand = str(r.brand);
    if (!product || !brand) continue;
    const key = `${brand}|${product}`;
    const t = by.get(key) ?? { product, brand, revenue: 0, units: 0 };
    t.revenue += num(r.revenue);
    t.units += num(r.units_fulfilled);
    by.set(key, t);
  }
  const all = [...by.values()].sort((a, b) => b.revenue - a.revenue);
  return ["NI", "Sassy"].flatMap((b) =>
    all
      .filter((x) => x.brand === b)
      .slice(0, perBrand)
      .map((x) => ({ ...x, revenue: Math.round(x.revenue), units: Math.round(x.units) })),
  );
}

async function alreadyScheduled(from: string, to: string) {
  const fromTs = `${from}T00:00:00Z`;
  const toTs = `${to}T23:59:59Z`;
  const [social, blog, steps, discounts] = await Promise.all([
    supabaseServer.from("social_posts").select("brand, caption, scheduled_at").eq("status", "scheduled").gte("scheduled_at", fromTs).lte("scheduled_at", toTs).order("scheduled_at").limit(60),
    supabaseServer.from("blog_posts").select("title, brand, publish_at").eq("status", "scheduled").gte("publish_at", fromTs).lte("publish_at", toTs).order("publish_at").limit(40),
    supabaseServer.from("automation_steps").select("automation_id, step_order, send_date").gte("send_date", from).lte("send_date", to).order("send_date").limit(60),
    supabaseServer.from("storefront_discounts").select("code, brand, kind, value, starts_at, ends_at, active").eq("active", true).limit(100),
  ]);
  const inWindow = (ts: string) => !!ts && ts.slice(0, 10) >= from && ts.slice(0, 10) <= to;
  return {
    social_posts: ((social.data ?? []) as Row[]).map((p) => ({ date: str(p.scheduled_at).slice(0, 10), brand: str(p.brand), about: str(p.caption).replace(/\s+/g, " ").slice(0, 80) })),
    blog_posts: ((blog.data ?? []) as Row[]).map((p) => ({ date: str(p.publish_at).slice(0, 10), brand: str(p.brand), title: str(p.title) })),
    automation_emails: ((steps.data ?? []) as Row[]).length,
    discount_codes: ((discounts.data ?? []) as Row[])
      // Live through the month: no end date, or one that falls in / after it.
      .filter((d) => (!str(d.ends_at) || str(d.ends_at).slice(0, 10) >= from) && (!str(d.starts_at) || str(d.starts_at).slice(0, 10) <= to))
      .map((d) => ({
        code: str(d.code),
        brand: str(d.brand),
        gives: str(d.kind) === "percent" ? `${num(d.value)}% off` : str(d.kind) === "fixed" ? `$${num(d.value)} off` : str(d.kind).replace(/_/g, " "),
        starts: inWindow(str(d.starts_at)) ? str(d.starts_at).slice(0, 10) : null,
        ends: str(d.ends_at) ? str(d.ends_at).slice(0, 10) : null,
      }))
      .slice(0, 20),
  };
}

export type PlanContext = Awaited<ReturnType<typeof gatherPlanContext>>;

/** Everything Sage should know before proposing a plan for `month` (YYYY-MM-01). */
export async function gatherPlanContext(month: string) {
  const notes: string[] = [];
  const from = month;
  const to = lastDay(month);
  // Dates a few weeks past the month matter too: wholesale buyers stock up
  // 6–10 weeks ahead, and a campaign often builds toward a date just after.
  const lookaheadTo = lastDay(shiftMonth(month, 2));
  const lastMonth = shiftMonth(monthKey("this"), -1);
  const sameMonthLastYear = shiftMonth(month, -12);

  const [wholesale, d2c, lastYear, recent, scheduled, companyDates] = await Promise.all([
    safe("Wholesale customer health", notes, () => customerHealth("customer_summary"), null),
    safe("D2C customer health", notes, () => customerHealth("d2c_customer_summary"), null),
    safe("Sales for the same month last year", notes, () => topSellers(sameMonthLastYear), []),
    safe("Last month's sales", notes, () => topSellers(lastMonth), []),
    safe("What is already scheduled", notes, () => alreadyScheduled(from, to), null),
    safe("Company key dates", notes, () => keyDatesForPlanning(from, lookaheadTo), []),
  ]);

  return {
    month,
    month_label: monthLabel(month),
    days: { from, to },
    key_dates_in_month: keyDatesBetween(from, to),
    key_dates_coming_after: keyDatesBetween(shiftMonth(month, 1), lookaheadTo),
    // Ours, from Key Dates: deadlines that can't be missed, with start-by and ready-by days.
    company_key_dates: companyDates,
    customers: {
      definitions: "current = ordered in the last 180 days · at risk = last order 181–365 days ago · churned = last order more than 365 days ago (the Customers pages' buckets)",
      wholesale,
      d2c,
    },
    best_sellers_same_month_last_year: { month: sameMonthLastYear, products: lastYear },
    best_sellers_last_month: { month: lastMonth, products: recent },
    already_scheduled_in_month: scheduled,
    ...(notes.length ? { could_not_read: notes } : {}),
  };
}

/* ─── Storage ─── */

const COLS = "id, month, status, goal, summary, items, created_by_name, approved_by_name, approved_at, created_at, updated_at";

/** The table arrives with migration 20261129050000; before it, everything reports "not ready". */
function missingTable(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === "42P01" || /marketing_plans/.test(error.message ?? "") || /schema cache/i.test(error.message ?? ""));
}

const pickOne = <T extends string>(v: unknown, allowed: readonly T[]): T | null => (allowed.includes(v as T) ? (v as T) : null);
const clean = (v: unknown, max: number) => str(v).replace(/\s+/g, " ").trim().slice(0, max);
const newId = () => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Any JSON → valid plan items (unknown kinds dropped, text trimmed, ids unique). */
export function normalizeItems(raw: unknown, month?: string): PlanItem[] {
  const seen = new Set<string>();
  const out: PlanItem[] = [];
  for (const r of Array.isArray(raw) ? raw.slice(0, 80) : []) {
    const o = (r && typeof r === "object" ? r : {}) as Row;
    const kind = pickOne(o.kind, PLAN_KINDS);
    const title = clean(o.title, 140);
    if (!kind || !title) continue;
    let id = clean(o.id, 40) || newId();
    while (seen.has(id)) id = newId();
    seen.add(id);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(str(o.date)) ? str(o.date) : null;
    const link = str(o.link).trim();
    out.push({
      id,
      kind,
      title,
      detail: str(o.detail).trim().slice(0, 600),
      // A date outside the planned month is almost always a slip — keep it only if it's close.
      date: date && month && Math.abs(new Date(date).getTime() - new Date(month).getTime()) > 75 * 86_400_000 ? null : date,
      brand: pickOne(o.brand, ["NI", "Sassy", "both"] as const),
      audience: kind === "email" ? pickOne(o.audience, PLAN_AUDIENCES) : null,
      channel: pickOne(o.channel, ["wholesale", "d2c", "both"] as const),
      status: pickOne(o.status, PLAN_ITEM_STATUSES) ?? "planned",
      // Only links into this app.
      link: link.startsWith("/") && !link.startsWith("//") ? link.slice(0, 300) : null,
    });
  }
  return out;
}

function toPlan(row: Row): MarketingPlan {
  const month = str(row.month).slice(0, 10);
  return {
    id: str(row.id),
    month,
    status: row.status === "approved" ? "approved" : "draft",
    goal: str(row.goal) || null,
    summary: str(row.summary) || null,
    items: normalizeItems(row.items, month),
    created_by_name: str(row.created_by_name) || null,
    approved_by_name: str(row.approved_by_name) || null,
    approved_at: str(row.approved_at) || null,
    created_at: str(row.created_at),
    updated_at: str(row.updated_at),
  };
}

export type PlanResult = { ready: boolean; plan: MarketingPlan | null };

export async function getPlan(month: string): Promise<PlanResult> {
  const { data, error } = await supabaseServer.from("marketing_plans").select(COLS).eq("month", month).maybeSingle();
  if (missingTable(error)) return { ready: false, plan: null };
  if (error) throw new Error(error.message);
  return { ready: true, plan: data ? toPlan(data as Row) : null };
}

async function nameOf(userId: string): Promise<string> {
  const { data } = await supabaseServer.from("profiles").select("first_name, email").eq("id", userId).maybeSingle();
  return str(data?.first_name).trim() || str(data?.email).split("@")[0] || "Team";
}

/**
 * Save the plan for a month (creates it, or replaces its goal / summary /
 * items). Changing an approved plan sends it back to draft: what was approved
 * is no longer what's written down.
 */
export async function savePlan(input: {
  month: string;
  goal?: string | null;
  summary?: string | null;
  items: unknown;
  context?: unknown;
  userId: string;
}): Promise<PlanResult & { reopened?: boolean }> {
  const existing = await getPlan(input.month);
  if (!existing.ready) return existing;
  const fields = {
    goal: clean(input.goal, 300) || null,
    summary: str(input.summary).trim().slice(0, 1500) || null,
    items: normalizeItems(input.items, input.month),
    ...(input.context !== undefined ? { context: input.context } : {}),
    updated_at: new Date().toISOString(),
  };
  if (existing.plan) {
    const reopened = existing.plan.status === "approved";
    const { data, error } = await supabaseServer
      .from("marketing_plans")
      .update({ ...fields, status: "draft", approved_by: null, approved_by_name: null, approved_at: null })
      .eq("id", existing.plan.id)
      .select(COLS)
      .single();
    if (error) throw new Error(error.message);
    return { ready: true, plan: toPlan(data as Row), reopened };
  }
  const { data, error } = await supabaseServer
    .from("marketing_plans")
    .insert({ month: input.month, status: "draft", ...fields, created_by: input.userId, created_by_name: await nameOf(input.userId) })
    .select(COLS)
    .single();
  if (error) throw new Error(error.message);
  return { ready: true, plan: toPlan(data as Row) };
}

/** Change single items (status, link, text, date) without touching the rest or the approval. */
export async function patchItems(
  month: string,
  changes: { id: string; status?: unknown; link?: unknown; title?: unknown; detail?: unknown; date?: unknown; remove?: boolean }[],
): Promise<PlanResult & { changed: number }> {
  const { ready, plan } = await getPlan(month);
  if (!ready || !plan) return { ready, plan, changed: 0 };
  let changed = 0;
  const items = plan.items.flatMap((it) => {
    const c = changes.find((x) => x.id === it.id);
    if (!c) return [it];
    changed += 1;
    if (c.remove) return [];
    return [
      {
        ...it,
        ...(c.status !== undefined ? { status: c.status } : {}),
        ...(c.link !== undefined ? { link: c.link } : {}),
        ...(c.title !== undefined ? { title: c.title } : {}),
        ...(c.detail !== undefined ? { detail: c.detail } : {}),
        ...(c.date !== undefined ? { date: c.date } : {}),
      },
    ];
  });
  if (!changed) return { ready, plan, changed };
  const { data, error } = await supabaseServer
    .from("marketing_plans")
    .update({ items: normalizeItems(items, month), updated_at: new Date().toISOString() })
    .eq("id", plan.id)
    .select(COLS)
    .single();
  if (error) throw new Error(error.message);
  return { ready: true, plan: toPlan(data as Row), changed };
}

export async function setApproval(month: string, approved: boolean, userId: string): Promise<PlanResult> {
  const { ready, plan } = await getPlan(month);
  if (!ready || !plan) return { ready, plan };
  const { data, error } = await supabaseServer
    .from("marketing_plans")
    .update(
      approved
        ? { status: "approved", approved_by: userId, approved_by_name: await nameOf(userId), approved_at: new Date().toISOString() }
        : { status: "draft", approved_by: null, approved_by_name: null, approved_at: null },
    )
    .eq("id", plan.id)
    .select(COLS)
    .single();
  if (error) throw new Error(error.message);
  return { ready: true, plan: toPlan(data as Row) };
}

/** Owners and admins sign off on the month's plan. */
export const canApprovePlan = (role: string | null | undefined) => role === "owner" || role === "admin";
