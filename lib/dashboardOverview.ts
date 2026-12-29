import { supabaseServer } from "@/lib/supabaseServer";
import { orderRef } from "@/lib/storefrontOrder";
import { getDashboardAccounting, type DashboardAccounting } from "@/lib/dashboardAccounting";
import { keyDateEvents } from "@/lib/keyDatesStore";
import { listPendingPosts, type PendingPost } from "@/lib/approvals";
import { listPendingResolutions, type PendingResolution } from "@/lib/supportResolutions";

/** The dashboard asks for approval only on posts going out this soon — the
 *  rest of the schedule waits on the Blog and Social pages until it's near. */
export const APPROVAL_WINDOW_DAYS = 2;

/**
 * The dashboard's "what needs doing" payload, read in one request:
 *
 *   • orders     orders that still have to be entered in Fishbowl
 *   • tickets    Customer Service chats still outstanding (waiting on a person,
 *                or a person is on it) — the same definition as the top-bar
 *                headphones badge
 *   • approvals  wholesale applications waiting for approve / deny
 *   • reviews    product reviews waiting for moderation
 *   • failedPosts social posts that failed to publish, fully or on one platform
 *   • accounting Amazon / commission / Faire chores that are due
 *                (lib/dashboardAccounting; owner and admin only)
 *   • events     dated things coming up, for the calendar: task due dates,
 *                scheduled social + blog posts, pinned automation emails,
 *                promotion start/end dates, planned marketing content
 *
 * Every source is wrapped so one missing table or column can never blank the
 * page; a failed source reports in `errors` and comes back empty.
 */

export type OverviewOrder = {
  id: string;
  /** The order reference as the Purchases page shows it (SASSY-1203, …-FAIRE). */
  ref: string;
  created_at: string;
  who: string;
  channel: "wholesale" | "d2c";
  store: string;
  source: string;
  status: string;
  payment_status: string | null;
  total: number;
};

export type OverviewTicket = {
  id: string;
  store: string;
  who: string;
  subject: string | null;
  status: "needs_human" | "human";
  last_message_at: string;
  refund_requested: boolean;
  agent_unread: boolean;
};

export type OverviewApproval = {
  id: string;
  business_name: string;
  contact_name: string | null;
  email: string | null;
  business_type: string | null;
  expected_monthly_volume: string | null;
  signup_store: string | null;
  created_at: string | null;
};

export type OverviewReview = {
  id: string;
  created_at: string;
  store: string;
  product_name: string;
  rating: number | null;
  title: string | null;
  body: string | null;
  display_name: string | null;
  verified: boolean;
};

export type OverviewFailedPost = {
  id: string;
  brand: string;
  caption: string;
  /** 'failed' = nothing went out; 'partial' = one platform did, one didn't. */
  status: "failed" | "partial";
  /** Platforms that did not publish, e.g. ["instagram"]. */
  failedPlatforms: string[];
  error: string | null;
  updated_at: string;
};

export type CalendarEventKind = "key" | "task" | "social" | "blog" | "email" | "promo" | "content";

export type OverviewEvent = {
  id: string;
  kind: CalendarEventKind;
  /** Local calendar day, yyyy-mm-dd. */
  date: string;
  title: string;
  detail: string;
  href: string;
};

export type DashboardOverview = {
  /** Orders not yet entered in Fishbowl, longest-waiting first (capped). */
  orders: OverviewOrder[];
  /** How many orders are waiting on Fishbowl entry in total. */
  ordersNewCount: number;
  tickets: OverviewTicket[];
  ticketsWaiting: number;
  approvals: OverviewApproval[];
  /** Product reviews awaiting moderation, oldest first (capped). */
  reviews: OverviewReview[];
  reviewsPending: number;
  failedPosts: OverviewFailedPost[];
  /** Scheduled blog and social posts not approved yet that go out within the
   *  next APPROVAL_WINDOW_DAYS days (or are already past due), soonest first. */
  pendingPosts: PendingPost[];
  /** False until the approvals migration (20261129040000) is applied. */
  postApprovalsReady: boolean;
  /** Whether the viewer may approve posts (owner / admin). */
  canApprovePosts: boolean;
  /** Chat resolutions (store credit / replacement / refund) waiting on the
   *  owner, oldest first. See lib/supportResolutions.ts. */
  resolutions: PendingResolution[];
  /** Whether the viewer may approve or decline them (owner only). */
  canDecideResolutions: boolean;
  /** Null for roles that can't open the Accounting pages. */
  accounting: DashboardAccounting | null;
  events: OverviewEvent[];
  errors: string[];
};

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v) || 0);

/** A timestamptz as the calendar day it falls on in US Central (FMG's day). */
function dayOf(ts: string): string {
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return ts.slice(0, 10);
  return d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

function timeOf(ts: string): string {
  return new Date(ts).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Chicago",
  });
}

/* ─── Orders ─── */

/** How many waiting orders the panel lists; the count covers all of them. */
const MAX_ORDERS = 5;

/**
 * Orders that still have to be entered in Fishbowl — the Purchases page's
 * "Needs Fishbowl" bucket (lib/storefrontOrder fulfillmentState): not
 * cancelled, not shipped, no fishbowl_entered_at stamp, not archived. Unpaid
 * D2C storefront rows are checkout-starts, not orders, and are left out the
 * same way the Purchases list leaves them out. Longest-waiting first.
 *
 * Deliberately NOT filtered by the Store picker in the nav: this is a work
 * queue, and an order waiting on Fishbowl is waiting whichever store is
 * selected.
 */
async function loadOrders(): Promise<{ orders: OverviewOrder[]; newCount: number }> {
  const build = (withArchive: boolean) => {
    let q = supabaseServer
      .from("orders")
      .select("*")
      .is("fishbowl_entered_at", null)
      .is("tracking_code", null)
      .neq("status", "cancelled")
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(300);
    if (withArchive) q = q.is("archived_at", null);
    return q;
  };
  let { data, error } = await build(true);
  if (error && /archived_at/i.test(error.message)) ({ data, error } = await build(false));
  if (error) throw new Error(error.message);

  const waiting = ((data ?? []) as Row[]).filter(
    (o) =>
      !(
        o.channel === "d2c" &&
        (str(o.source) || "storefront") === "storefront" &&
        o.payment_status !== "paid"
      ),
  );
  const count = waiting.length;

  const orders = waiting.slice(0, MAX_ORDERS).map((o) => ({
    id: str(o.id),
    ref: orderRef({
      id: str(o.id),
      store: str(o.store),
      number: o.number == null ? null : num(o.number),
      source: str(o.source) || undefined,
      external_ref: str(o.external_ref) || undefined,
    } as Parameters<typeof orderRef>[0]),
    created_at: str(o.created_at),
    who: str(o.business_name) || str(o.contact_name) || str(o.email) || "Order",
    channel: (o.channel === "wholesale" ? "wholesale" : "d2c") as "wholesale" | "d2c",
    store: str(o.store),
    source: str(o.source) || "storefront",
    status: str(o.status) || "new",
    payment_status: str(o.payment_status) || null,
    total: num(o.total),
  }));
  return { orders, newCount: count };
}

/* ─── Support tickets ─── */

async function loadTickets(store: string | null): Promise<OverviewTicket[]> {
  const run = (cols: string) => {
    let q = supabaseServer
      .from("support_conversations")
      .select(cols)
      .in("status", ["needs_human", "human"])
      .order("last_message_at", { ascending: false })
      .limit(25);
    if (store) q = q.eq("store", store);
    return q.returns<Row[]>();
  };
  const BASE = "id, store, email, name, status, subject, last_message_at, agent_unread";
  let { data, error } = await run(`${BASE}, refund_requested`);
  if (error && /refund_requested/i.test(error.message)) ({ data, error } = await run(BASE));
  if (error) throw new Error(error.message);

  return (data ?? [])
    .map((c) => ({
      id: str(c.id),
      store: str(c.store),
      who: str(c.name) || str(c.email) || "Customer",
      subject: str(c.subject) || null,
      status: (c.status === "human" ? "human" : "needs_human") as "needs_human" | "human",
      last_message_at: str(c.last_message_at),
      refund_requested: c.refund_requested === true,
      agent_unread: c.agent_unread === true,
    }))
    // A customer nobody has picked up outranks one already being helped.
    .sort((a, b) =>
      a.status === b.status
        ? b.last_message_at.localeCompare(a.last_message_at)
        : a.status === "needs_human"
          ? -1
          : 1,
    );
}

/* ─── Wholesale approvals ─── */

async function loadApprovals(store: string | null): Promise<OverviewApproval[]> {
  const { data, error } = await supabaseServer
    .from("storefront_profiles")
    .select("*")
    .eq("role", "wholesale")
    .eq("wholesale_status", "pending")
    .order("created_at", { ascending: true })
    .limit(50);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[])
    .filter((p) => !store || !p.signup_store || p.signup_store === store)
    .map((p) => ({
      id: str(p.id),
      business_name: str(p.business_name) || str(p.contact_name) || str(p.email) || "Wholesale applicant",
      contact_name: str(p.contact_name) || null,
      email: str(p.email) || null,
      business_type: str(p.business_type) || null,
      expected_monthly_volume: str(p.expected_monthly_volume) || null,
      signup_store: str(p.signup_store) || null,
      created_at: str(p.created_at) || null,
    }));
}

/* ─── Product reviews awaiting moderation ─── */

const MAX_REVIEWS = 5;

async function loadReviews(store: string | null): Promise<{ reviews: OverviewReview[]; pending: number }> {
  let q = supabaseServer
    .from("product_reviews")
    .select("id, created_at, store, product_name, rating, title, body, display_name, verified", { count: "exact" })
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(MAX_REVIEWS);
  if (store) q = q.eq("store", store);
  const { data, error, count } = await q;
  if (error) throw new Error(error.message);
  const reviews = ((data ?? []) as Row[]).map((r) => ({
    id: str(r.id),
    created_at: str(r.created_at),
    store: str(r.store),
    product_name: str(r.product_name) || "Product",
    rating: r.rating == null ? null : num(r.rating),
    title: str(r.title) || null,
    body: str(r.body) || null,
    display_name: str(r.display_name) || null,
    verified: r.verified === true,
  }));
  return { reviews, pending: count ?? reviews.length };
}

/* ─── Social posts that failed to publish ─── */

const FAILED_POST_DAYS = 30;

async function loadFailedPosts(brand: string | null): Promise<OverviewFailedPost[]> {
  let q = supabaseServer
    .from("social_posts")
    .select("id, brand, title, caption, status, platforms, results, last_error, updated_at")
    .in("status", ["failed", "partial"])
    // A failure older than this has been seen or no longer matters.
    .gte("updated_at", new Date(Date.now() - FAILED_POST_DAYS * 86_400_000).toISOString())
    .order("updated_at", { ascending: false })
    .limit(10);
  if (brand) q = q.eq("brand", brand);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((p) => {
    const platforms = Array.isArray(p.platforms) ? (p.platforms as string[]) : [];
    const results = (p.results && typeof p.results === "object" ? p.results : {}) as Record<
      string,
      { status?: string; error?: string } | undefined
    >;
    const failedPlatforms = platforms.filter((pl) => results[pl]?.status !== "published");
    const platformError = failedPlatforms.map((pl) => results[pl]?.error).find(Boolean);
    return {
      id: str(p.id),
      brand: str(p.brand),
      caption: str(p.title).trim() || str(p.caption).replace(/\s+/g, " ").trim(),
      status: (p.status === "partial" ? "partial" : "failed") as "failed" | "partial",
      failedPlatforms: failedPlatforms.length ? failedPlatforms : platforms,
      error: str(p.last_error) || platformError || null,
      updated_at: str(p.updated_at),
    };
  });
}

/* ─── Calendar events ─── */

async function taskEvents(from: string, to: string): Promise<OverviewEvent[]> {
  const { data, error } = await supabaseServer
    .from("tasks")
    .select("id, name, due_date, owner, priority")
    .neq("status", "done")
    .gte("due_date", from)
    .lte("due_date", to)
    .order("due_date", { ascending: true })
    .order("id", { ascending: true })
    .limit(300);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((t) => ({
    id: `task:${str(t.id)}`,
    kind: "task" as const,
    date: str(t.due_date).slice(0, 10),
    title: str(t.name) || "Task",
    detail: ["Task due", str(t.owner), str(t.priority)].filter(Boolean).join(" · "),
    href: `/task-list/${str(t.id)}`,
  }));
}

async function socialEvents(fromTs: string, toTs: string, brand: string | null): Promise<OverviewEvent[]> {
  let q = supabaseServer
    .from("social_posts")
    .select("id, brand, platforms, caption, scheduled_at")
    .eq("status", "scheduled")
    .gte("scheduled_at", fromTs)
    .lte("scheduled_at", toTs)
    .order("scheduled_at", { ascending: true })
    .limit(200);
  if (brand) q = q.eq("brand", brand);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((p) => {
    const platforms = Array.isArray(p.platforms) ? (p.platforms as string[]) : [];
    const caption = str(p.caption).replace(/\s+/g, " ").trim();
    return {
      id: `social:${str(p.id)}`,
      kind: "social" as const,
      date: dayOf(str(p.scheduled_at)),
      title: caption ? caption.slice(0, 70) : "Social post",
      detail: [
        "Social post",
        str(p.brand),
        platforms.map((x) => (x === "instagram" ? "Instagram" : "Facebook")).join(" + "),
        timeOf(str(p.scheduled_at)),
      ]
        .filter(Boolean)
        .join(" · "),
      href: "/marketing/social",
    };
  });
}

async function blogEvents(fromTs: string, toTs: string, brand: string | null): Promise<OverviewEvent[]> {
  let q = supabaseServer
    .from("blog_posts")
    .select("id, title, brand, publish_at")
    .eq("status", "scheduled")
    .gte("publish_at", fromTs)
    .lte("publish_at", toTs)
    .order("publish_at", { ascending: true })
    .limit(100);
  if (brand) q = q.eq("brand", brand);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((b) => ({
    id: `blog:${str(b.id)}`,
    kind: "blog" as const,
    date: dayOf(str(b.publish_at)),
    title: str(b.title) || "Blog post",
    detail: ["Blog post goes live", str(b.brand), timeOf(str(b.publish_at))].filter(Boolean).join(" · "),
    href: "/marketing/blog",
  }));
}

async function emailEvents(from: string, to: string): Promise<OverviewEvent[]> {
  const { data, error } = await supabaseServer
    .from("automation_steps")
    .select("id, automation_id, step_order, send_date")
    .gte("send_date", from)
    .lte("send_date", to)
    .order("send_date", { ascending: true })
    .limit(200);
  if (error) throw new Error(error.message);
  const steps = (data ?? []) as Row[];
  if (steps.length === 0) return [];

  const ids = Array.from(new Set(steps.map((s) => str(s.automation_id))));
  const { data: autos } = await supabaseServer.from("automations").select("id, name, enabled").in("id", ids);
  const byId = new Map(((autos ?? []) as Row[]).map((a) => [str(a.id), a]));

  return steps.map((s) => {
    const a = byId.get(str(s.automation_id));
    return {
      id: `email:${str(s.id)}`,
      kind: "email" as const,
      date: str(s.send_date).slice(0, 10),
      title: `${str(a?.name) || "Automation"} — email ${num(s.step_order)}`,
      detail: a?.enabled === false ? "Automation email · automation is off" : "Automation email sends",
      href: "/automations",
    };
  });
}

async function promoEvents(from: string, to: string): Promise<OverviewEvent[]> {
  const { data, error } = await supabaseServer
    .from("promotions")
    .select("id, name, code, status, starts_at, ends_at")
    .in("status", ["active", "scheduled"])
    .limit(200);
  if (error) throw new Error(error.message);
  const out: OverviewEvent[] = [];
  for (const p of (data ?? []) as Row[]) {
    const label = str(p.name) || str(p.code) || "Promotion";
    for (const [edge, ts] of [["starts", str(p.starts_at)], ["ends", str(p.ends_at)]] as const) {
      if (!ts) continue;
      const date = dayOf(ts);
      if (date < from || date > to) continue;
      out.push({
        id: `promo:${str(p.id)}:${edge}`,
        kind: "promo",
        date,
        title: `${label} ${edge}`,
        detail: ["Promotion", str(p.code)].filter(Boolean).join(" · "),
        href: "/storefronts/discounts",
      });
    }
  }
  return out;
}

async function contentEvents(from: string, to: string, brand: string | null): Promise<OverviewEvent[]> {
  let q = supabaseServer
    .from("marketing_content")
    .select("id, publish_date, platform, content_type, brand")
    .gte("publish_date", from)
    .lte("publish_date", to)
    .order("publish_date", { ascending: true })
    .limit(200);
  if (brand) q = q.eq("brand", brand);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((c) => ({
    id: `content:${str(c.id)}`,
    kind: "content" as const,
    date: str(c.publish_date).slice(0, 10),
    title: [str(c.platform), str(c.content_type)].filter(Boolean).join(" — ") || "Planned content",
    detail: ["Planned content", str(c.brand)].filter(Boolean).join(" · "),
    href: "/marketing",
  }));
}

/* ─── Aggregate ─── */

export async function getDashboardOverview(opts: {
  /** "NI" | "Sassy" | null for both. */
  brand: string | null;
  /** Calendar window, yyyy-mm-dd inclusive. */
  from: string;
  to: string;
  /** The viewer is an owner or admin: load the Accounting card, and they
   *  may approve posts. */
  includeAccounting: boolean;
  payments: boolean;
  /** The viewer is an owner: they may decide chat resolutions. */
  isOwner?: boolean;
}): Promise<DashboardOverview> {
  const { brand, from, to, includeAccounting } = opts;
  const store = brand === "NI" ? "ni" : brand === "Sassy" ? "sassy" : null;
  // Pad the timestamp window a day each side; rows are bucketed by Central day.
  const fromTs = new Date(`${from}T00:00:00Z`).toISOString();
  const toTs = new Date(new Date(`${to}T00:00:00Z`).getTime() + 2 * 86_400_000).toISOString();

  const errors: string[] = [];
  async function safe<T>(label: string, fallback: T, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`[dashboard-overview] ${label} failed:`, msg);
      errors.push(label);
      return fallback;
    }
  }

  // Started first so the commission task, when it has just been created, is
  // there for the calendar's task read below.
  const accounting = includeAccounting ? await getDashboardAccounting(safe, opts.payments) : null;

  const [ordersRes, tickets, approvals, reviewsRes, failedPosts, pending, resolutions, keyDates, ...eventGroups] = await Promise.all([
    safe("orders", { orders: [] as OverviewOrder[], newCount: 0 }, () => loadOrders()),
    safe("tickets", [] as OverviewTicket[], () => loadTickets(store)),
    safe("approvals", [] as OverviewApproval[], () => loadApprovals(store)),
    safe("reviews", { reviews: [] as OverviewReview[], pending: 0 }, () => loadReviews(store)),
    safe("failed posts", [] as OverviewFailedPost[], () => loadFailedPosts(brand)),
    safe("post approvals", { ready: true, posts: [] as PendingPost[] }, () => listPendingPosts(brand, APPROVAL_WINDOW_DAYS)),
    safe("chat resolutions", [] as PendingResolution[], async () => (await listPendingResolutions(store)).resolutions),
    safe("key dates", { events: [], taskIds: [] } as Awaited<ReturnType<typeof keyDateEvents>>, () => keyDateEvents(from, to)),
    safe("tasks", [] as OverviewEvent[], () => taskEvents(from, to)),
    safe("social", [] as OverviewEvent[], () => socialEvents(fromTs, toTs, brand)),
    safe("blog", [] as OverviewEvent[], () => blogEvents(fromTs, toTs, brand)),
    safe("emails", [] as OverviewEvent[], () => emailEvents(from, to)),
    safe("promotions", [] as OverviewEvent[], () => promoEvents(from, to)),
    safe("content", [] as OverviewEvent[], () => contentEvents(from, to, brand)),
  ]);

  // A key date's task is the same deadline: show it once.
  const keyTasks = new Set(keyDates.taskIds.map((id) => `task:${id}`));
  const events = [
    ...keyDates.events.map((e): OverviewEvent => ({ ...e, kind: "key", href: "/key-dates" })),
    ...eventGroups.flat().filter((e) => !keyTasks.has(e.id)),
  ]
    .filter((e) => e.date >= from && e.date <= to)
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

  return {
    orders: ordersRes.orders,
    ordersNewCount: ordersRes.newCount,
    tickets,
    ticketsWaiting: tickets.filter((t) => t.status === "needs_human").length,
    approvals,
    reviews: reviewsRes.reviews,
    reviewsPending: reviewsRes.pending,
    failedPosts,
    pendingPosts: pending.posts,
    postApprovalsReady: pending.ready,
    canApprovePosts: includeAccounting,
    resolutions,
    canDecideResolutions: opts.isOwner === true,
    accounting,
    events,
    errors,
  };
}
