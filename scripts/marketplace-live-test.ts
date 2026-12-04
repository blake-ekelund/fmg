/**
 * Phase 5 live test: live updates, on the hidden MarketTime item only
 * (160-00-04, discontinued, which no buyer sees).
 *
 *   npx tsx scripts/marketplace-live-test.ts            dry run: reads only
 *   npx tsx scripts/marketplace-live-test.ts --live     runs the steps below, then restores
 *
 * Steps, each checked by reading the listing back:
 *   1. Before any manual push, a "save" sends nothing (nothing is live).
 *   2. A first push by hand makes the description live.
 *   3. The next "save" is sent on its own, and logged as a live update.
 *   4. After someone edits the listing on the site, the next "save" is HELD
 *      and the site's text is left alone.
 *   5. The description is put back as it started and live is turned off.
 *
 * Needs migration 20261204120000_marketplace_live.sql. Rows are written to
 * marketplace_live and marketplace_push_log under the name "TEST 160-00-04".
 */
import { readFileSync } from "node:fs";
import path from "node:path";

for (const line of readFileSync(path.join(process.cwd(), ".env.local"), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const LIVE = process.argv.includes("--live");
const SITE = "markettime" as const;
const REF = { recordID: 14806112 };
const LABEL = "TEST 160-00-04";

const ok = (label: string, pass: boolean, extra = "") => {
  console.log(`  ${pass ? "ok  " : "FAIL"} ${label}${extra ? `: ${extra}` : ""}`);
  return pass;
};

async function main() {
  const push = await import("../lib/marketplacePush");
  const live = await import("../lib/marketplaceLive");
  const store = await import("../lib/marketplaceLiveStore");
  const rules = await import("../lib/marketplacePushRules");
  const mt = await import("../lib/markettimeInventory");
  console.log(LIVE ? "LIVE RUN: changes the hidden MarketTime item's description, then puts it back." : "Dry run: reads only.");

  const item = await mt.getMarketTimeItem(REF.recordID);
  if (!item) throw new Error("the hidden item is gone");
  if (item.discontinued !== true) throw new Error("the item is no longer discontinued, so it was left alone");
  const start = await push.readListingByRef(SITE, REF);
  const original = start.now.description;
  console.log(`  "${start.title}" · discontinued · description ${original.length} characters`);
  if (/\[FMG live test/.test(original)) throw new Error("a test marker is already on it from an unfinished run");

  const state = await store.readLive(LABEL);
  console.log(`  live table: ${state.ready ? "ready" : "NOT SET UP (apply migration 20261204120000_marketplace_live.sql)"}${state.paused ? " · paused" : ""}`);
  if (!LIVE) {
    console.log("  DRY RUN: nothing written");
    return;
  }
  if (!state.ready) throw new Error("the live table isn't set up");
  if (state.paused) throw new Error("live updates are paused; resume them first");
  await store.turnOff(SITE, LABEL, [], "live test");

  /** The plan a save would produce if FMG's description were `text` (prices and UPC as the listing has them). */
  const planFor = async (text: string) => {
    const now = (await push.readListingByRef(SITE, REF)).now;
    return {
      site: SITE,
      sku: LABEL,
      product: "Live test",
      title: start.title,
      status: start.status,
      ref: REF,
      lines: rules.planLines(SITE, { description: text, wholesale: now.wholesale, retail: now.retail, upc: now.upc ?? null }, now),
      readAt: new Date().toISOString(),
    };
  };
  const read = async () => (await push.readListingByRef(SITE, REF)).now.description;
  let pass = true;

  try {
    // 1. Nothing is live yet.
    const r1 = await live.syncLiveForTest(SITE, LABEL, await planFor(original + " [FMG live test 1]"));
    pass = ok("1. before a manual push, a save sends nothing", r1.sent.length === 0 && (await read()) === original) && pass;

    // 2. The first push by hand (what pushToListing does: push, then mark the field live).
    const first = original + " [FMG live test 2]";
    const manual = await push.pushTestChanges(SITE, REF, LABEL, [{ field: "description", label: "Description", kind: "text", from: original, to: first }]);
    if (manual.status === "ok") await store.markSent(SITE, LABEL, [{ field: "description", value: first }], "live test", true);
    const after2 = await store.readLive(LABEL);
    pass = ok("2. a push by hand makes the description live", manual.status === "ok" && after2.rows.some((r) => r.field === "description" && !r.off_at) && (await read()) === first) && pass;

    // 3. The next save goes on its own.
    const second = original + " [FMG live test 3]";
    const r3 = await live.syncLiveForTest(SITE, LABEL, await planFor(second));
    const log = await push.readPushLog({ sku: LABEL, limit: 1 });
    pass = ok("3. the next save is sent on its own", r3.sent.join() === "Description" && r3.held.length === 0 && (await read()) === second, JSON.stringify(r3)) && pass;
    pass = ok("3. …and logged as a live update", log.rows[0]?.auto === true && log.rows[0]?.status === "ok") && pass;

    // 4. Someone edits the listing on the site; the next save must not overwrite it.
    const edited = original + " [edited on the site]";
    const fresh = await mt.getMarketTimeItem(REF.recordID);
    await mt.putMarketTimeItem(fresh!, { description: edited });
    const r4 = await live.syncLiveForTest(SITE, LABEL, await planFor(original + " [FMG live test 4]"));
    const after4 = await store.readLive(LABEL);
    pass = ok("4. a save after a site edit is held, not sent", r4.sent.length === 0 && r4.held.length === 1 && (await read()) === edited, r4.held[0]?.reason ?? "") && pass;
    pass = ok("4. …and the hold is recorded", !!after4.rows.find((r) => r.field === "description")?.held_reason) && pass;
  } finally {
    // 5. Always put it back.
    const fresh = await mt.getMarketTimeItem(REF.recordID);
    if (fresh && String(fresh.description ?? "") !== original) await mt.putMarketTimeItem(fresh, { description: original });
    await store.turnOff(SITE, LABEL, [], "live test");
    const end = await store.readLive(LABEL);
    pass = ok("5. description is the original, live is off", (await read()) === original && end.rows.every((r) => !!r.off_at)) && pass;
  }
  console.log(`\nmarkettime live: ${pass ? "PASSED" : "FAILED"}`);
  if (!pass) process.exitCode = 1;
}

main().catch((e) => {
  console.log(`  ERROR ${e instanceof Error ? e.message : String(e)}`);
  process.exitCode = 1;
});
