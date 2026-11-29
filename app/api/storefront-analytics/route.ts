import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";

/**
 * Storefront web analytics. Reads the wholesale project's analytics_events
 * (the storefronts beacon into it via their own /api/track), aggregates a
 * recent window in-memory, and hands the dashboard ready-to-render rollups.
 *
 * The table doesn't exist until supabase/analytics.sql is run on the wholesale
 * project, so a missing table reports notReady — the page then shows an honest
 * "not collecting yet" state instead of an error.
 *
 * Aggregating in-memory (not SQL) mirrors the Purchases route: at current
 * storefront volume the recent window is small. If it grows, move these
 * rollups into a Postgres function / materialized view.
 */

type EventRow = {
  id: number;
  created_at: string;
  store: string | null;
  visitor_id: string;
  session_id: string;
  event_type: "pageview" | "engaged" | "click" | string;
  path: string | null;
  referrer: string | null;
  button_id: string | null;
  label: string | null;
  dwell_ms: number | null;
  device: string | null;
  country: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
};

const MAX_ROWS = 50_000;
/** PostgREST hands back at most this many rows per request, whatever .limit() asks for. */
const PAGE = 1000;

/** The two storefronts. The orders table also holds Faire and MarketTime
 *  orders (store = "faire" | "markettime"), which are not storefront checkouts. */
const STOREFRONTS = ["sassy", "ni"];

/** Each store's own domain — a referrer from it is a page reload, not a source. */
const OWN_HOSTS: Record<string, string[]> = {
  sassy: ["sassyandco.com"],
  ni: ["redek.io"],
};

/** A visitor referred from one of these is staff or a developer. */
const STAFF_HOSTS = new Set(["app.fragrancemarketinggroup.com", "localhost", "127.0.0.1"]);

/** Referrers that say nothing about where a shopper came from. */
function isNoiseReferrer(host: string, store: string | null): boolean {
  if (STAFF_HOSTS.has(host)) return true;
  if (host === "checkout.stripe.com" || host.endsWith(".vercel.app")) return true;
  return !!store && (OWN_HOSTS[store] ?? []).includes(host);
}

const CENTRAL_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Chicago",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** YYYY-MM-DD in Central time — the business day, not the UTC one (which
 *  rolled an evening's visits and orders into the next day). */
function dayKey(iso: string | Date): string {
  return CENTRAL_DAY.format(typeof iso === "string" ? new Date(iso) : iso);
}

function referrerSource(ref: string | null): string | null {
  if (!ref) return null;
  try {
    const host = new URL(ref).hostname.replace(/^www\./, "");
    return host || null;
  } catch {
    return null;
  }
}

/** Top-N of a label→count map, as sorted [{ key, label, count }]. */
function topN(
  counts: Map<string, { label: string | null; count: number }>,
  n: number,
) {
  return [...counts.entries()]
    .map(([key, v]) => ({ key, label: v.label, count: v.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, n);
}

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const admin = wholesalePortalAdmin();
  if (!admin) {
    return NextResponse.json(
      {
        error:
          "Supabase isn't connected — set NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY in .env.local.",
      },
      { status: 500 },
    );
  }

  const url = new URL(request.url);
  const days = Math.min(Math.max(Number(url.searchParams.get("days")) || 7, 1), 90);
  const store = url.searchParams.get("store"); // optional 'sassy' | 'ni'
  const since = new Date(Date.now() - days * 86_400_000).toISOString();

  /* Read the whole window a page at a time, oldest first. A single request
     stops at the server's row cap, so the longer ranges used to lose their
     oldest events without saying so. Ordered by id: a stable key, so pages
     can't overlap or skip. */
  const all: EventRow[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    let query = admin
      .from("analytics_events")
      .select(
        "id, created_at, store, visitor_id, session_id, event_type, path, referrer, button_id, label, dwell_ms, device, country, utm_source, utm_medium, utm_campaign",
      )
      .gte("created_at", since)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (store) query = query.eq("store", store);
    const { data, error } = await query;
    if (error) {
      if (/schema cache|does not exist|relation/i.test(error.message)) {
        return NextResponse.json({ notReady: true });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    all.push(...((data ?? []) as EventRow[]));
    if (!data || data.length < PAGE) break;
  }
  const capped = all.length >= MAX_ROWS;

  /* Leave out traffic that isn't shoppers. The stores stopped recording most
     of this in Nov 2026; this also cleans what was recorded before then.
       - no country: the request never went through Vercel, i.e. a dev machine
       - /preview pages: the Website editor
       - any visitor who arrived from the FMG portal or localhost: staff */
  const staffVisitors = new Set<string>();
  for (const r of all) {
    const host = referrerSource(r.referrer);
    if (host && STAFF_HOSTS.has(host)) staffVisitors.add(r.visitor_id);
  }
  const rows = all.filter(
    (r) => r.country && !(r.path ?? "").startsWith("/preview") && !staffVisitors.has(r.visitor_id),
  );
  const excluded = { events: all.length - rows.length, staffVisitors: staffVisitors.size };

  // ---- rollups ----
  const visitors = new Set<string>();
  const sessions = new Set<string>();
  let pageviews = 0;
  let clicks = 0;
  let engaged = 0;
  let dwellSum = 0;

  const perDay = new Map<string, { pageviews: number; visitors: Set<string> }>();
  const pages = new Map<string, { label: string | null; count: number }>();
  const buttons = new Map<string, { label: string | null; count: number }>();
  const devices = new Map<string, number>();
  const referrers = new Map<string, { label: string | null; count: number }>();
  const campaigns = new Map<string, { label: string | null; count: number }>();
  // Where a visit came from is a fact about the visit, so it counts once — on
  // the session's first pageview — not once per page viewed.
  const sourced = new Set<string>();

  // Seed every day in the window so the chart has a continuous axis.
  for (let i = days - 1; i >= 0; i--) {
    const key = dayKey(new Date(Date.now() - i * 86_400_000));
    perDay.set(key, { pageviews: 0, visitors: new Set() });
  }

  for (const r of rows) {
    visitors.add(r.visitor_id);
    sessions.add(r.session_id);
    const day = perDay.get(dayKey(r.created_at));

    if (r.event_type === "pageview") {
      pageviews++;
      if (day) {
        day.pageviews++;
        day.visitors.add(r.visitor_id);
      }
      if (r.path) {
        const e = pages.get(r.path) ?? { label: null, count: 0 };
        e.count++;
        pages.set(r.path, e);
      }
      if (r.device) devices.set(r.device, (devices.get(r.device) ?? 0) + 1);
      if (!sourced.has(r.session_id)) {
        sourced.add(r.session_id);
        const src = referrerSource(r.referrer);
        if (src && !isNoiseReferrer(src, r.store)) {
          const e = referrers.get(src) ?? { label: null, count: 0 };
          e.count++;
          referrers.set(src, e);
        }
        // Tagged links (utm_source / utm_medium / utm_campaign on the landing URL).
        if (r.utm_source || r.utm_campaign) {
          const key = [r.utm_source ?? "(no source)", r.utm_campaign ?? r.utm_medium]
            .filter(Boolean)
            .join(" · ");
          const e = campaigns.get(key) ?? { label: null, count: 0 };
          e.count++;
          campaigns.set(key, e);
        }
      }
    } else if (r.event_type === "click") {
      clicks++;
      const id = r.button_id ?? "(unknown)";
      const e = buttons.get(id) ?? { label: r.label, count: 0 };
      e.count++;
      if (!e.label && r.label) e.label = r.label;
      buttons.set(id, e);
    } else if (r.event_type === "engaged") {
      engaged++;
      if (typeof r.dwell_ms === "number") dwellSum += r.dwell_ms;
    }
  }

  // ---- checkouts + abandoned carts (orders table, same wholesale project) ----
  // A D2C order is created `unpaid` at checkout-start and flipped to `paid` by
  // the Stripe webhook, so an aged, still-unpaid, non-cancelled D2C order is an
  // abandoned cart. Wholesale orders are placed on terms (no Stripe payment at
  // checkout), so they count as completed regardless of payment_status.
  let checkoutsTotal = 0;
  let checkoutsRevenue = 0;
  let abandonedTotal = 0;
  let abandonedRevenue = 0;
  const checkoutsByDay = new Map<string, number>();
  for (const [date] of perDay) checkoutsByDay.set(date, 0);
  const abandonedBefore = Date.now() - 60 * 60 * 1000; // ≥1h old = not mid-checkout

  // Storefront orders only — with no store picked this used to count every
  // Faire and MarketTime order as a storefront checkout.
  const orderRows: Record<string, unknown>[] = [];
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data: page, error: oErr } = await admin
      .from("orders")
      .select("id, created_at, total, status, payment_status, channel")
      .gte("created_at", since)
      .in("store", store ? [store] : STOREFRONTS)
      .order("id", { ascending: true })
      .range(from, from + PAGE - 1);
    if (oErr || !page) break;
    orderRows.push(...(page as Record<string, unknown>[]));
    if (page.length < PAGE) break;
  }
  for (const o of orderRows as unknown as {
    created_at: string;
    total: number | null;
    status: string | null;
    payment_status: string | null;
    channel: string | null;
  }[]) {
    if (o.status === "cancelled") continue;
    const completed = o.channel !== "d2c" || o.payment_status === "paid";
    if (completed) {
      checkoutsTotal++;
      checkoutsRevenue += Number(o.total) || 0;
      const k = dayKey(o.created_at);
      if (checkoutsByDay.has(k)) checkoutsByDay.set(k, (checkoutsByDay.get(k) ?? 0) + 1);
    } else if (
      o.channel === "d2c" &&
      o.payment_status === "unpaid" &&
      new Date(o.created_at).getTime() < abandonedBefore
    ) {
      abandonedTotal++;
      abandonedRevenue += Number(o.total) || 0;
    }
  }

  const journeys = sessionJourneys(rows);

  const byDay = [...perDay.entries()].map(([date, v]) => ({
    date,
    pageviews: v.pageviews,
    visitors: v.visitors.size,
    checkouts: checkoutsByDay.get(date) ?? 0,
  }));

  return NextResponse.json({
    notReady: false,
    range: { days, since },
    capped,
    excluded,
    checkouts: {
      total: checkoutsTotal,
      revenue: Math.round(checkoutsRevenue * 100) / 100,
    },
    abandoned: {
      total: abandonedTotal,
      revenue: Math.round(abandonedRevenue * 100) / 100,
    },
    totals: {
      pageviews,
      uniqueVisitors: visitors.size,
      sessions: sessions.size,
      clicks,
      engaged,
      avgDwellMs: engaged ? Math.round(dwellSum / engaged) : 0,
      engagedRate: pageviews ? engaged / pageviews : 0,
    },
    byDay,
    topPages: topN(pages, 12),
    topButtons: topN(buttons, 12),
    devices: [...devices.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count),
    topReferrers: topN(referrers, 8),
    topCampaigns: topN(campaigns, 8),
    journeys,
  });
}

// ---- session journeys: buyers vs. everyone else ----------------------------
// A session (one browser tab's visit, per the tracker's sessionStorage id)
// "bought" when it reached /cart/confirmed — both stores land there from
// Stripe, and Stripe's redirect keeps the tab, so the session id survives.

/** Coarse page type, so paths compare across products/collections. */
function pageType(path: string): string {
  if (path === "/") return "Home";
  if (path.startsWith("/cart/confirmed")) return "Order placed";
  if (path.startsWith("/cart")) return "Bag";
  if (path.startsWith("/products/")) return "Product";
  if (/^\/(shop|collections|fragrances|gifts)(\/|$)/.test(path)) return "Shop";
  if (/^\/(blog|journal)(\/|$)/.test(path)) return "Journal";
  if (path.startsWith("/account")) return "Account";
  if (path.startsWith("/wholesale")) return "Wholesale";
  return "Info";
}

type SessionAgg = {
  start: number;
  end: number;
  steps: { at: number; type: string }[];
  checkoutClick: boolean;
};

function sessionJourneys(rows: EventRow[]) {
  const byId = new Map<string, SessionAgg>();
  for (const r of rows) {
    const at = new Date(r.created_at).getTime();
    let s = byId.get(r.session_id);
    if (!s) {
      s = { start: at, end: at, steps: [], checkoutClick: false };
      byId.set(r.session_id, s);
    }
    s.start = Math.min(s.start, at);
    s.end = Math.max(s.end, at);
    if (r.event_type === "pageview" && r.path) s.steps.push({ at, type: pageType(r.path) });
    if (r.event_type === "click" && r.button_id === "checkout") s.checkoutClick = true;
  }

  type Group = {
    sessions: number;
    pagesSum: number;
    durationSum: number;
    reached: Map<string, number>;
    paths: Map<string, number>;
    entries: Map<string, number>;
  };
  const blank = (): Group => ({
    sessions: 0,
    pagesSum: 0,
    durationSum: 0,
    reached: new Map(),
    paths: new Map(),
    entries: new Map(),
  });
  const buyers = blank();
  const others = blank();
  const funnel = { sessions: 0, product: 0, bag: 0, checkout: 0, bought: 0 };

  for (const s of byId.values()) {
    if (!s.steps.length) continue;
    s.steps.sort((a, b) => a.at - b.at);
    const types = new Set(s.steps.map((x) => x.type));
    const bought = types.has("Order placed");
    const g = bought ? buyers : others;
    g.sessions++;
    g.pagesSum += s.steps.length;
    g.durationSum += s.end - s.start;
    for (const t of types) g.reached.set(t, (g.reached.get(t) ?? 0) + 1);
    const entry = s.steps[0].type;
    g.entries.set(entry, (g.entries.get(entry) ?? 0) + 1);
    // Collapse repeats (Product → Product → Product reads as one Product
    // stretch) and keep the first six stretches so paths group together.
    const path: string[] = [];
    for (const x of s.steps) if (path[path.length - 1] !== x.type) path.push(x.type);
    const key = path.length > 6 ? [...path.slice(0, 6), "…"].join(" → ") : path.join(" → ");
    g.paths.set(key, (g.paths.get(key) ?? 0) + 1);

    funnel.sessions++;
    if (types.has("Product")) funnel.product++;
    if (types.has("Bag") || bought) funnel.bag++;
    if (s.checkoutClick || bought) funnel.checkout++;
    if (bought) funnel.bought++;
  }

  const summarize = (g: Group) => ({
    sessions: g.sessions,
    avgPages: g.sessions ? Math.round((g.pagesSum / g.sessions) * 10) / 10 : 0,
    avgDurationMs: g.sessions ? Math.round(g.durationSum / g.sessions) : 0,
    /** Share of sessions that saw each page type at least once. */
    reached: Object.fromEntries(
      [...g.reached.entries()].map(([k, n]) => [k, g.sessions ? n / g.sessions : 0]),
    ),
    topEntries: [...g.entries.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    topPaths: [...g.paths.entries()]
      .map(([key, count]) => ({ key, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
  });

  return { funnel, buyers: summarize(buyers), others: summarize(others) };
}
