/**
 * Marketplace listings, phase 5: live updates.
 *
 * A field goes live on a site the first time someone pushes it there by hand
 * (lib/marketplacePush.ts records that). After a product is saved, syncLive
 * sends the product's LIVE fields that changed to their site, through the same
 * log, write and read-back as a manual push, so every live update can be seen
 * and undone like one. Fields nobody has pushed by hand are never sent.
 *
 * What is sent and what is held: lib/marketplaceLiveRules.ts.
 *
 * syncLive is called after a save by a signed-in person (the product page,
 * the Website editor's product copy, Sage). It is never run on a schedule.
 */
import { buildPushPlan, pushLive, type PushOutcome, type PushPlan } from "@/lib/marketplacePush";
import { FIELD_LABEL, SITE_NAME, type PushField, type PushSite } from "@/lib/marketplacePushRules";
import { decideLive } from "@/lib/marketplaceLiveRules";
import { markHeld, markSent, markSettled, readLive, type LiveRow } from "@/lib/marketplaceLiveStore";

export type LiveSiteResult = {
  site: PushSite;
  /** Labels of the fields sent just now. */
  sent: string[];
  held: { label: string; reason: string }[];
  /** Set when the site took the change but the read-back needs a look. */
  check: string | null;
};

export type LiveSyncResult = {
  ready: boolean;
  paused: boolean;
  sites: LiveSiteResult[];
};

const SITES: PushSite[] = ["markettime", "faire"];

/** One at a time per product, so two quick saves can't race each other onto a listing. */
const running = new Map<string, Promise<LiveSyncResult>>();

export async function syncLive(sku: string, user: { id: string; name: string }): Promise<LiveSyncResult> {
  const key = sku.trim().toUpperCase();
  const before = running.get(key);
  const run = (async () => {
    if (before) await before.catch(() => undefined);
    return syncOnce(key, user);
  })();
  running.set(key, run);
  try {
    return await run;
  } finally {
    if (running.get(key) === run) running.delete(key);
  }
}

async function syncOnce(sku: string, user: { id: string; name: string }): Promise<LiveSyncResult> {
  const live = await readLive(sku);
  const on = live.rows.filter((r) => !r.off_at);
  if (!live.ready || live.paused || !on.length) return { ready: live.ready, paused: live.paused, sites: [] };

  const sites: LiveSiteResult[] = [];
  for (const site of SITES) {
    const rows = on.filter((r) => r.site === site);
    if (!rows.length) continue;
    sites.push(await syncSite(site, sku, rows, user));
  }
  return { ready: true, paused: false, sites };
}

async function syncSite(
  site: PushSite,
  sku: string,
  rows: LiveRow[],
  user: { id: string; name: string },
  /** Where the plan comes from. Real saves read FMG and the listing by SKU; the test hands one in. */
  readPlan: () => Promise<PushPlan> = () => buildPushPlan(site, sku),
): Promise<LiveSiteResult> {
  const result: LiveSiteResult = { site, sent: [], held: [], check: null };
  const holdAll = async (reason: string) => {
    result.held = rows.map((r) => ({ label: FIELD_LABEL[r.field] ?? r.field, reason }));
    await markHeld(site, sku, rows.map((r) => ({ field: r.field, reason })));
    return result;
  };

  let plan: PushPlan;
  try {
    plan = await readPlan();
  } catch (e) {
    return holdAll(e instanceof Error ? e.message : `${SITE_NAME[site]} couldn't be read.`);
  }

  const decision = decideLive(SITE_NAME[site], plan.lines, rows.map((r) => ({ field: r.field, lastValue: r.last_value })));
  // Independent copy is pushed only from the site's own review, never as
  // a side effect of saving another field on the product.
  if(plan.separateDescription && decision.send.includes("description")){
    decision.send=decision.send.filter(field=>field!=="description");
    decision.holds.push({field:"description",label:FIELD_LABEL.description,reason:"Review this separate description on the Marketplaces tab before sending."});
  }
  await markSettled(site, sku, decision.settled);
  result.held = decision.holds.map((h) => ({ label: h.label, reason: h.reason }));
  await markHeld(site, sku, decision.holds);

  if (decision.send.length) {
    const lines = plan.lines.filter((l) => decision.send.includes(l.field));
    let outcome: PushOutcome;
    try {
      outcome = await pushLive(plan, decision.send, user);
    } catch (e) {
      const reason = e instanceof Error ? e.message : `${SITE_NAME[site]} didn't take it.`;
      await markHeld(site, sku, lines.map((l) => ({ field: l.field, reason })));
      result.held.push(...lines.map((l) => ({ label: l.label, reason })));
      return result;
    }
    if (outcome.status === "ok") {
      await markSent(site, sku, lines.map((l) => ({ field: l.field, value: l.to })), user.name, false);
      result.sent = lines.map((l) => l.label);
    } else {
      // The site took it but the read-back wasn't clean: stop sending until a person has looked.
      const reason = outcome.detail ?? "The listing needs a look.";
      await markHeld(site, sku, lines.map((l) => ({ field: l.field, reason })));
      result.check = reason;
      result.held.push(...lines.map((l) => ({ label: l.label, reason })));
    }
  }
  return result;
}

/**
 * For scripts/marketplace-live-test.ts only: run one site's live update against
 * a plan the script built for a hidden test listing (which has no FMG product
 * or SKU to read a plan from), under a "TEST …" name in marketplace_live.
 */
export async function syncLiveForTest(site: PushSite, label: string, plan: PushPlan): Promise<LiveSiteResult> {
  const live = await readLive(label);
  if (!live.ready) throw new Error("Live updates aren't set up yet. (Migration 20261204120000_marketplace_live.sql needs to be applied.)");
  const rows = live.rows.filter((r) => r.site === site && !r.off_at);
  return syncSite(site, label, rows, { id: "00000000-0000-0000-0000-000000000000", name: "live test" }, async () => plan);
}

/** A sentence for whoever just saved, or null when nothing happened. */
export function liveSummary(r: LiveSyncResult): { tone: "ok" | "held"; text: string } | null {
  const sent = r.sites.filter((s) => s.sent.length).map((s) => `${SITE_NAME[s.site]} (${s.sent.join(", ").toLowerCase()})`);
  const held = r.sites.flatMap((s) => s.held.map((h) => `${SITE_NAME[s.site]} ${h.label.toLowerCase()}: ${h.reason}`));
  if (!sent.length && !held.length) return null;
  const parts: string[] = [];
  if (sent.length) parts.push(`Sent to ${sent.join(" and ")}.`);
  if (held.length) parts.push(`Held, not sent: ${held.join(" ")}`);
  return { tone: held.length ? "held" : "ok", text: parts.join(" ") };
}

export type { PushField };
