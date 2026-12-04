import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { levelsForSkus, loadPointBStock, snapshotAgeHours, type PointBStock } from "@/lib/faireInventory";
import {
  currentQty,
  getMarketTimeItem,
  listMarketTimeItems,
  markettimeInventoryConfigured,
  pushMarketTimeQty,
  setMarketTimeQty,
  unexpectedChanges,
  type QtyChange,
} from "@/lib/markettimeInventory";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET /api/cron/markettime-inventory-sync
 *
 * Publishes available stock to MarketTime so the quantity reps see there is
 * the one we can ship. Same source as the Faire sync: Point B's live AVAILABLE
 * count, falling back per part to the newest Fishbowl snapshot. Only items
 * whose number differs from what MarketTime already holds are written.
 *
 * Schedule: with faire-inventory-sync, an hour after each Fishbowl inventory
 * refresh (and twice per window, for the same EST/EDT reason).
 *
 * HARD GATE: the scheduled run writes nothing unless env
 * MARKETTIME_INVENTORY_SYNC is "on". Quantities are visible to reps and
 * retailers, and the write path sends a whole item record, so this ships dark.
 *
 * Auth: Vercel cron Bearer CRON_SECRET, or a signed-in user.
 *   ?dry=1            report what would be sent, write nothing. Works with the
 *                     gate off.
 *   ?only=100-00-01   limit the run to one item number.
 *   ?only=…&live=1    (owner / admin, signed in) write that ONE item even with
 *                     the gate off, re-read it, and report every other field
 *                     that changed. This is the test to run before switching
 *                     the gate on: `otherFieldsChanged` must come back empty.
 */

/** Same reasoning as the Faire sync: stale stock is worse than no update. */
const MAX_SNAPSHOT_AGE_HOURS = 26;

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const authz = request.headers.get("authorization") ?? "";
  const isCron = !!cronSecret && authz === `Bearer ${cronSecret}`;
  const user = isCron ? null : await requireInternalUser(request);
  if (!isCron && !user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const params = new URL(request.url).searchParams;
  const dry = params.get("dry") === "1";
  const only = (params.get("only") ?? "").trim();
  const flag = (process.env.MARKETTIME_INVENTORY_SYNC ?? "").replace(/["'\s]/g, "").toLowerCase();
  const enabled = ["on", "true", "1", "yes"].includes(flag);
  // The one-item test: a person, not the schedule, and only an owner or admin.
  const oneItemTest =
    !dry && !!only && params.get("live") === "1" && !!user && (user.access === "owner" || user.access === "admin");

  if (!markettimeInventoryConfigured()) {
    console.warn("markettime-inventory-sync: MarketTime isn't configured — dark");
    return NextResponse.json({ note: "MarketTime isn't configured — inventory sync is dark.", dry });
  }
  if (!enabled && !dry && !oneItemTest) {
    console.warn("markettime-inventory-sync: MARKETTIME_INVENTORY_SYNC is not on — nothing pushed");
    return NextResponse.json({
      note: "MARKETTIME_INVENTORY_SYNC is not 'on' — nothing pushed. Add ?dry=1 to preview.",
      pushed: 0,
    });
  }
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });

  try {
    const ageHours = await snapshotAgeHours(admin);
    if (ageHours === null) return NextResponse.json({ error: "No inventory snapshot on file." }, { status: 503 });
    if (ageHours > MAX_SNAPSHOT_AGE_HOURS) {
      return NextResponse.json(
        {
          error: `Inventory snapshot is ${ageHours.toFixed(1)}h old (limit ${MAX_SNAPSHOT_AGE_HOURS}h) — refusing to publish stale stock to MarketTime. Check fishbowl-inventory-sync.`,
        },
        { status: 503 },
      );
    }

    let pointb: PointBStock | null = null;
    let pointbNote: string | null = null;
    try {
      pointb = await loadPointBStock(admin);
      if (!pointb) pointbNote = "Point B isn't connected — used the Fishbowl snapshot.";
    } catch (e) {
      pointbNote = `Point B read failed (${e instanceof Error ? e.message : String(e)}) — used the Fishbowl snapshot.`;
    }

    const everything = await listMarketTimeItems();
    const items = only ? everything.filter((i) => i.itemNumber.trim().toUpperCase() === only.toUpperCase()) : everything;
    if (only && !items.length) {
      return NextResponse.json({ error: `MarketTime has no live item numbered ${only}.` }, { status: 404 });
    }

    // No faireCommitted: MarketTime keeps no committed count to add back.
    const { levels, missing, sources } = await levelsForSkus(
      admin,
      items.map((i) => i.itemNumber.trim()),
      { pointb },
    );
    const qtyByNumber = new Map(levels.map((l) => [l.sku, l.on_hand_quantity]));
    const changes: QtyChange[] = [];
    let unchanged = 0;
    for (const item of items) {
      const to = qtyByNumber.get(item.itemNumber.trim());
      if (to === undefined) continue; // no stock count on our side — never sent
      const from = currentQty(item);
      if (from === to) unchanged++;
      else changes.push({ item, from, to });
    }

    // A source that can count almost nothing is broken; don't half-apply it.
    if (!only && levels.length < 50) {
      return NextResponse.json(
        { error: `Only ${levels.length} of ${items.length} MarketTime items have a stock count — refusing to run.` },
        { status: 503 },
      );
    }

    const summary = {
      snapshotAgeHours: Number(ageHours.toFixed(1)),
      source: pointbNote ?? "Point B available (Fishbowl only where Point B can't count the part)",
      sources,
      marketTimeItems: items.length,
      withStockCount: levels.length,
      alreadyRight: unchanged,
      toChange: changes.length,
      changes: changes.slice(0, 400).map((c) => ({ item: c.item.itemNumber, from: c.from, to: c.to })),
      // Displays, prepacks, kits and anything else we hold no count for.
      skippedNoStockCount: missing,
    };

    if (dry) {
      console.info(`markettime-inventory-sync: DRY would change ${changes.length} of ${levels.length}`);
      return NextResponse.json({ dry: true, enabled, pushed: 0, ...summary });
    }

    if (oneItemTest && !enabled) {
      const c = changes[0];
      if (!c) return NextResponse.json({ note: `${only} already shows the right quantity — nothing to write.`, ...summary });
      await setMarketTimeQty(c.item, c.to);
      const after = await getMarketTimeItem(c.item.recordID);
      const other = after ? unexpectedChanges(c.item, after) : null;
      console.info(`markettime-inventory-sync: one-item test ${only} ${c.from} -> ${c.to}; other fields changed: ${other?.length ?? "unread"}`);
      return NextResponse.json({
        test: true,
        item: only,
        from: c.from,
        to: c.to,
        nowShows: after ? currentQty(after) : null,
        // Must be empty before the switch goes on.
        otherFieldsChanged: other,
      });
    }

    const result = await pushMarketTimeQty(changes);
    console.info(
      `markettime-inventory-sync: pushed ${result.sent} of ${changes.length} (${result.failed.length} failed); source ${pointbNote ?? "Point B"}; snapshot ${ageHours.toFixed(1)}h`,
    );
    if (result.failed.length) console.error("markettime-inventory-sync failures:", JSON.stringify(result.failed.slice(0, 10)));
    return NextResponse.json({ dry: false, enabled, pushed: result.sent, failed: result.failed, ...summary });
  } catch (e) {
    console.error("markettime-inventory-sync failed:", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
