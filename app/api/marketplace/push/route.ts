import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { buildPushPlan, pushToListing, readPushLog, undoPush } from "@/lib/marketplacePush";
import { pushImage } from "@/lib/marketplaceImagePush";
import { followFairePhotoOrder, setFairePhotos } from "@/lib/marketplaceImageSet";
import { followMarketTimePhotoOrder, setMarketTimePhotos, type FollowOutcome } from "@/lib/marketplaceImageSetMt";
import { PUSH_FIELDS, type PushField, type PushSite } from "@/lib/marketplacePushRules";
import { liveSummary, syncLive } from "@/lib/marketplaceLive";
import { readLive, setPaused, turnOff } from "@/lib/marketplaceLiveStore";
import { canEditCatalog } from "@/lib/catalogAccess";

export const runtime = "nodejs";
// Setting a photo list adds, waits for Faire, then removes: it can take a couple of minutes.
export const maxDuration = 300;

/**
 * GET  /api/marketplace/push?sku=X&site=markettime|faire   the preview: what a push would change (reads only)
 * GET  /api/marketplace/push?log=1[&sku=X]                 recent pushes
 * POST /api/marketplace/push  { action: "push", sku, site, fields: [...], seen: { field: value } }
 * POST /api/marketplace/push  { action: "image", sku, site, assetId }   one FMG photo (lib/marketplaceImagePush.ts)
 * POST /api/marketplace/push  { action: "photos", sku, site: "faire", use: [assetId…], keep: [imageId…] }   set the listing's whole photo list (lib/marketplaceImageSet.ts)
 * POST /api/marketplace/push  { action: "photos", sku, site: "markettime", use: [assetId…] }              main image then extras, in that order (lib/marketplaceImageSetMt.ts)
 * POST /api/marketplace/push  { action: "undo", id }
 * POST /api/marketplace/push  { action: "sync", sku }                   after a save: send this product's LIVE fields (lib/marketplaceLive.ts)
 * POST /api/marketplace/push  { action: "photo-order", sku }            after the product's photos were reordered: MarketTime's and Faire's photos follow (followMarketTimePhotoOrder, followFairePhotoOrder)
 * POST /api/marketplace/push  { action: "live-off", sku, site, fields? } stop sending a product's fields on their own
 * POST /api/marketplace/push  { action: "pause", paused }               pause or resume every live update
 *
 * A field goes live on a site the first time an owner or admin pushes it by
 * hand. "sync" is open to anyone who may edit the catalog, because it only
 * carries a save they were allowed to make to listings already made live.
 *
 * Pushes one product's description and prices from FMG to its existing
 * MarketTime or Faire listing (lib/marketplacePush.ts). Anyone who can open
 * Products can preview and read the log; only owners and admins
 * can push or undo.
 */
const canPush = (access: string | null) => access === "owner" || access === "admin";
const isSite = (v: unknown): v is PushSite => v === "markettime" || v === "faire";

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canOpenPath(user.access as UserRole, "/products/marketplaces")) {
    return NextResponse.json({ error: "Your account can't open Products." }, { status: 403 });
  }
  const params = new URL(request.url).searchParams;
  const sku = (params.get("sku") ?? "").trim();
  try {
    if (params.get("log") === "1") {
      const log = await readPushLog({ sku: sku || undefined, limit: sku ? 20 : 50 });
      return NextResponse.json({ ...log, canPush: canPush(user.access) });
    }
    const site = params.get("site");
    if (!sku || !isSite(site)) return NextResponse.json({ error: "Send a sku and a site (markettime or faire)." }, { status: 400 });
    const [plan, log, live] = await Promise.all([buildPushPlan(site, sku), readPushLog({ sku, limit: 20 }), readLive(sku)]);
    return NextResponse.json({
      plan,
      canPush: canPush(user.access),
      logReady: log.ready,
      log: log.rows.filter((r) => r.site === site),
      live: live.rows.filter((r) => r.site === site && !r.off_at),
      liveReady: live.ready,
      livePaused: live.paused,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    paused?: boolean;
    id?: string;
    assetId?: string;
    use?: unknown;
    keep?: unknown;
    sku?: string;
    site?: string;
    fields?: unknown;
    seen?: Record<string, unknown>;
  } | null;
  const who = { id: user.id, name: user.email ?? "FMG staff" };
  // After a save: anyone who may edit the catalog. Sends only fields already made live.
  if (body?.action === "sync") {
    if (!canEditCatalog(user.access)) return NextResponse.json({ ready: true, paused: false, sites: [], summary: null });
    if (!body.sku) return NextResponse.json({ error: "Send a sku." }, { status: 400 });
    try {
      const result = await syncLive(body.sku, who);
      return NextResponse.json({ ...result, summary: liveSummary(result) });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
    }
  }
  // After this product's photos were put in a new order: MarketTime's and Faire's photos follow.
  // Open to catalog editors for the same reason as "sync": it only reorders
  // photos that are already on the listing. Stops with every other live update.
  if (body?.action === "photo-order") {
    const none: FollowOutcome = { status: "none", detail: null };
    if (!canEditCatalog(user.access)) return NextResponse.json({ markettime: none, faire: none });
    if (!body.sku) return NextResponse.json({ error: "Send a sku." }, { status: 400 });
    try {
      if ((await readLive(body.sku)).paused) return NextResponse.json({ markettime: none, faire: none });
      // Each site on its own: one failing doesn't stop the other.
      const safe = (job: Promise<FollowOutcome>) => job.catch((e): FollowOutcome => ({ status: "held", detail: e instanceof Error ? e.message : String(e) }));
      const [markettime, faire] = await Promise.all([safe(followMarketTimePhotoOrder(body.sku, who)), safe(followFairePhotoOrder(body.sku, who))]);
      return NextResponse.json({ markettime, faire });
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
    }
  }
  if (!canPush(user.access)) return NextResponse.json({ error: "Only owners and admins can push to the marketplaces." }, { status: 403 });
  try {
    if (body?.action === "pause") {
      await setPaused(body.paused === true, who.name);
      return NextResponse.json({ paused: body.paused === true });
    }
    if (body?.action === "live-off") {
      if (!body.sku || !isSite(body.site)) return NextResponse.json({ error: "Send a sku and a site." }, { status: 400 });
      const off = (Array.isArray(body.fields) ? body.fields : []).filter((f): f is PushField => PUSH_FIELDS.includes(f as PushField));
      await turnOff(body.site, body.sku, off, who.name);
      return NextResponse.json({ ok: true });
    }
    if (body?.action === "undo") {
      if (!body.id || !/^[0-9a-f-]{36}$/i.test(body.id)) return NextResponse.json({ error: "Send the id of the push to undo." }, { status: 400 });
      return NextResponse.json(await undoPush(body.id, who));
    }
    if (body?.action === "image") {
      if (!body.sku || !isSite(body.site) || !body.assetId || !/^[0-9a-f-]{36}$/i.test(body.assetId)) {
        return NextResponse.json({ error: "Send a sku, a site and the photo to push." }, { status: 400 });
      }
      return NextResponse.json(await pushImage({ site: body.site, sku: body.sku, assetId: body.assetId, user: who }));
    }
    if (body?.action === "photos") {
      if (!body.sku || !isSite(body.site)) return NextResponse.json({ error: "Send a sku and a site (markettime or faire)." }, { status: 400 });
      const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length < 100) : []);
      if (body.site === "markettime") return NextResponse.json(await setMarketTimePhotos({ sku: body.sku, use: strings(body.use), user: who }));
      return NextResponse.json(await setFairePhotos({ sku: body.sku, use: strings(body.use), keep: strings(body.keep), user: who }));
    }
    if (body?.action !== "push") return NextResponse.json({ error: "Send an action: push, image, photos, undo, sync, live-off or pause." }, { status: 400 });
    const fields = (Array.isArray(body.fields) ? body.fields : []).filter((f): f is PushField => PUSH_FIELDS.includes(f as PushField));
    if (!body.sku || !isSite(body.site)) return NextResponse.json({ error: "Send a sku and a site (markettime or faire)." }, { status: 400 });
    return NextResponse.json(await pushToListing({ site: body.site, sku: body.sku, fields, seen: body.seen ?? {}, user: who }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 });
  }
}
