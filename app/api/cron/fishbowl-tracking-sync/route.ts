import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { fishbowlConfigured, withFishbowl } from "@/lib/fishbowl";
import { resolveCarrier } from "@/lib/tracking";
import { notifyStorefrontShipped } from "@/lib/storefrontShipped";
import { markFaireOrderShipped } from "@/lib/faire";
import {
  fishbowlCustomerPo,
  orderRef,
  type StorefrontOrder,
} from "@/lib/storefrontOrder";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET /api/cron/fishbowl-tracking-sync
 *
 * Closes the fulfillment loop: watches Fishbowl for tracking numbers landing
 * on the sales orders we pushed (SO number = the storefront ref, e.g.
 * SASSY-1007), and on the no-tracking → tracking transition:
 *
 *  1. writes carrier + tracking_code + shipped_at onto the order — the same
 *     columns the manual shipment editor sets, so the FMG Purchases view AND
 *     the customer's storefront order/account page update immediately;
 *  2. pings the storefront's /api/orders/shipped endpoint, which sends the
 *     customer their "your order is on its way" email exactly once (it claims
 *     shipped_email_at atomically — retries can't double-send).
 *
 * Fishbowl facts (see lib/fishbowlQueries.ts SHIPMENTS_SQL): tracking lives
 * per-carton on shipcarton.trackingNum (ship.soId = so.id); a pre-printed
 * label has a tracking number but NULL dateShipped, so we only treat a carton
 * as shipped once dateShipped is set. Carrier names are ~96% "RATESHOP", so
 * the linkable carrier is derived from the tracking-number format
 * (lib/tracking.ts resolveCarrier).
 *
 * Auth: Vercel cron Bearer CRON_SECRET, or a signed-in user.
 *   ?dry=1 — report what would be updated, touch nothing.
 */

// How long an order is watched, counted from when it was placed. It was 60,
// which dropped orders placed in August that shipped in late October (prebooks
// and future-ship orders) before their tracking existed.
const LOOKBACK_DAYS = 180;

/** Orders per Fishbowl query — see the batching note at the query. Measured
 *  2026-12-05: ~4,300 URL characters is accepted, ~10,000 is refused (414). */
const BATCH = 20;

/** Fishbowl datetimes have a malformed tz offset ("...000-05") that
 *  new Date() rejects — take the leading YYYY-MM-DD (same fix as the sales
 *  sync) and stamp noon UTC so the calendar date survives all timezones. */
function parseShipDate(value: unknown): string | null {
  const m = String(value ?? "").match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? `${m[1]}T12:00:00.000Z` : null;
}

const sqlQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authz = request.headers.get("authorization") ?? "";
  const isCron = !!cronSecret && authz === `Bearer ${cronSecret}`;
  if (!isCron) {
    const user = await requireInternalUser(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!fishbowlConfigured()) {
    return NextResponse.json(
      { error: "Fishbowl isn't configured (FISHBOWL_API_URL / _USER / _PASS)." },
      { status: 500 },
    );
  }
  const admin = wholesalePortalAdmin();
  if (!admin) {
    return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  }

  const dry = new URL(request.url).searchParams.get("dry") === "1";

  // Orders we've entered into Fishbowl that don't have tracking yet.
  const since = new Date(Date.now() - LOOKBACK_DAYS * 86400_000).toISOString();
  const { data: orders, error } = await admin
    .from("orders")
    .select("*")
    .not("fishbowl_entered_at", "is", null)
    .is("tracking_code", null)
    .neq("status", "cancelled")
    .gte("created_at", since)
    .returns<StorefrontOrder[]>();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Fishbowl now auto-assigns SO numbers with the storefront ref riding as
  // Customer PO — so match on BOTH: fishbowl_estimate_num holds the real SO
  // number for new pushes, while the ref (SASSY-####) matches customerPO (new)
  // or so.num (orders pushed before the auto-number switch).
  /** Marketplace orders (Faire/MarketTime) sit in Fishbowl under a BARE ref as
   *  customerPO (e.g. `ZJUHGM7VPR`, sometimes `#`-prefixed) — never the
   *  "-FAIRE"/"-MKTTIME" form — so they match on a substring of customerPO,
   *  not an exact SO num / PO key.
   *
   *  TWO refs for MarketTime, because two identifiers are in play: the
   *  recordID (what we used to write) and the RETAILER's own PO (what ops
   *  keys, and what we write now — see fishbowlCustomerPo). Searching only the
   *  recordID missed every hand-keyed MarketTime SO, so tracking never landed
   *  on those orders and the customer never got a shipped email. */
  const bareMarketplaceRefs = (o: StorefrontOrder): string[] => {
    if (o.source !== "faire" && o.source !== "markettime" && o.source !== "prebook") return [];
    return [o.external_ref, o.external_po]
      .map((v) => String(v ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase())
      .filter((v) => v.length >= 6);
  };

  /** The same refs AS WRITTEN, for the ones that carry punctuation. A retailer
   *  PO like `KK083126-NI` sits in Fishbowl with its hyphen, and the stripped
   *  form `KK083126NI` is not a substring of that — so the stripped LIKE alone
   *  never fetched those SOs (32 MarketTime orders, found 2026-12-05). The
   *  comparison in code below strips both sides, so it only needs the rows. */
  const writtenMarketplaceRefs = (o: StorefrontOrder): string[] => {
    if (o.source !== "faire" && o.source !== "markettime" && o.source !== "prebook") return [];
    return [o.external_ref, o.external_po]
      .map((v) => String(v ?? "").trim())
      .filter((v) => /[^A-Za-z0-9]/.test(v) && v.replace(/[^A-Za-z0-9]/g, "").length >= 6);
  };

  const waiting = (orders ?? []).map((o) => ({
    order: o,
    soNum: o.fishbowl_estimate_num ?? orderRef(o),
    poRef: fishbowlCustomerPo(o),
    bareRefs: bareMarketplaceRefs(o),
    writtenRefs: writtenMarketplaceRefs(o),
  }));
  if (waiting.length === 0) {
    return NextResponse.json({ watched: 0, shipped: [] });
  }

  // One Fishbowl session: any shipped cartons for those SOs? Storefront orders
  // match exactly on SO num / Customer PO; marketplace orders match on their
  // bare ref appearing anywhere in customerPO (LIKE — tolerates the `#` prefix).
  //
  // Asked in BATCHES. The SQL travels in the URL (/api/data-query?query=…), so
  // one query for the whole waiting list has a ceiling: on 2026-11-03 a
  // MarketTime import took the list to 153 orders, the URL to ~25,000
  // characters, and every run failed from then on — no order got tracking for
  // a month. 25 orders is ~4,000 characters. Still one login / one seat.
  const cartons = await withFishbowl(async (query) => {
    const out: Record<string, unknown>[] = [];
    for (let i = 0; i < waiting.length; i += BATCH) {
      const batch = waiting.slice(i, i + BATCH);
      const keys = Array.from(
        new Set(batch.flatMap((w) => [sqlQuote(w.soNum), sqlQuote(w.poRef)])),
      ).join(",");
      const likeClause = [
        ...Array.from(new Set(batch.flatMap((w) => w.bareRefs))).map(
          (ref) => `so.customerPO LIKE '%${ref}%'`, // ref is [A-Z0-9] only → injection-safe
        ),
        // Written refs can hold anything, so they go through sqlQuote; % and _
        // are dropped rather than left to act as wildcards.
        ...Array.from(new Set(batch.flatMap((w) => w.writtenRefs))).map(
          (ref) => `so.customerPO LIKE ${sqlQuote(`%${ref.replace(/[%_\\]/g, "")}%`)}`,
        ),
      ].join(" OR ");
      out.push(
        ...(await query(
          `SELECT so.num AS orderNum, so.customerPO AS poNum, carrier.name AS carrier,
                  shipcarton.trackingNum AS trackingNum, ship.dateShipped AS dateShipped
           FROM shipcarton
           JOIN ship ON shipcarton.shipId = ship.id
           JOIN so ON ship.soId = so.id
           LEFT JOIN carrier ON ship.carrierId = carrier.id
           WHERE shipcarton.trackingNum IS NOT NULL AND shipcarton.trackingNum <> ''
             AND ship.dateShipped IS NOT NULL
             AND (so.num IN (${keys}) OR so.customerPO IN (${keys})${likeClause ? ` OR ${likeClause}` : ""})`,
        )),
      );
    }
    return out;
  });

  // First shipped carton per SO wins (multi-carton orders share a shipment;
  // the customer email links one number). Index by both SO num and PO ref for
  // exact matches, and keep an alnum-normalized PO list for marketplace
  // contains-matches.
  type Hit = { so: string; carrier: string | null; trackingNum: string; dateShipped: unknown };
  const bySo = new Map<string, Hit>();
  const byPoAlnum: Array<{ poAlnum: string; hit: Hit }> = [];
  for (const c of cartons as Array<Record<string, unknown>>) {
    const hit: Hit = {
      so: `${String(c.orderNum ?? "")} (PO ${String(c.poNum ?? "")})`,
      carrier: (c.carrier as string) ?? null,
      trackingNum: String(c.trackingNum),
      dateShipped: c.dateShipped,
    };
    for (const key of [String(c.orderNum ?? ""), String(c.poNum ?? "")]) {
      if (key && !bySo.has(key)) bySo.set(key, hit);
    }
    const poAlnum = String(c.poNum ?? "").replace(/[^A-Za-z0-9]/g, "").toUpperCase();
    if (poAlnum) byPoAlnum.push({ poAlnum, hit });
  }

  const shipped: Array<Record<string, unknown>> = [];
  const failed: Array<Record<string, unknown>> = [];
  for (const { order, soNum, poRef, bareRefs } of waiting) {
    const hit =
      bySo.get(soNum) ??
      bySo.get(poRef) ??
      bareRefs.reduce<Hit | undefined>(
        (found, ref) => found ?? byPoAlnum.find((c) => c.poAlnum.includes(ref))?.hit,
        undefined,
      );
    if (!hit) continue;
    const carrier = resolveCarrier(hit.carrier, hit.trackingNum);
    const entry = {
      ref: orderRef(order),
      soNum,
      // The Fishbowl SO the tracking was read from, so a wrong match shows.
      matched: hit.so,
      carrier,
      tracking: hit.trackingNum,
    };
    if (dry) {
      shipped.push({ ...entry, dry: true });
      continue;
    }
    const { error: updateError } = await admin
      .from("orders")
      .update({
        carrier,
        tracking_code: hit.trackingNum,
        shipped_at: parseShipDate(hit.dateShipped) ?? new Date().toISOString(),
      })
      .eq("id", order.id)
      .is("tracking_code", null); // never clobber a hand-entered number
    if (updateError) {
      failed.push({ ...entry, error: updateError.message });
      continue;
    }
    // Faire orders confirm back to the marketplace (their API is how the
    // retailer gets notified); MarketTime has no ship-back yet, so we just
    // record tracking locally; storefront orders email the customer directly.
    if (order.source === "faire") {
      try {
        const faire = await markFaireOrderShipped(orderRef(order), carrier, hit.trackingNum);
        shipped.push({ ...entry, faire: faire.detail });
      } catch (err) {
        shipped.push({
          ...entry,
          faire: `Faire notify failed: ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    } else if (order.source === "markettime") {
      // Tracking recorded on the order; no MarketTime ship-back / customer email.
      shipped.push({ ...entry, note: "tracking recorded (no MarketTime ship-back)" });
    } else if (order.source === "prebook") {
      // A prebook isn't a storefront checkout — no storefront shipped email.
      shipped.push({ ...entry, note: "tracking recorded (holiday prebook)" });
    } else {
      const emailed = await notifyStorefrontShipped(order.store, order.number);
      shipped.push({ ...entry, emailed });
    }
  }

  return NextResponse.json({ watched: waiting.length, shipped, failed, dry });
}
