import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { buildPushPlan, pushToListing, readPushLog, undoPush } from "@/lib/marketplacePush";
import { pushImage } from "@/lib/marketplaceImagePush";
import { PUSH_FIELDS, type PushField, type PushSite } from "@/lib/marketplacePushRules";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * GET  /api/marketplace/push?sku=X&site=markettime|faire   the preview: what a push would change (reads only)
 * GET  /api/marketplace/push?log=1[&sku=X]                 recent pushes
 * POST /api/marketplace/push  { action: "push", sku, site, fields: [...], seen: { field: value } }
 * POST /api/marketplace/push  { action: "image", sku, site, assetId }   one FMG photo (lib/marketplaceImagePush.ts)
 * POST /api/marketplace/push  { action: "undo", id }
 *
 * Pushes one product's description and prices from FMG to its existing
 * MarketTime or Faire listing (lib/marketplacePush.ts). Anyone who can open
 * Marketplace Listings can preview and read the log; only owners and admins
 * can push or undo.
 */
const canPush = (access: string | null) => access === "owner" || access === "admin";
const isSite = (v: unknown): v is PushSite => v === "markettime" || v === "faire";

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canOpenPath(user.access as UserRole, "/products/marketplaces")) {
    return NextResponse.json({ error: "Your account can't open Marketplace Listings." }, { status: 403 });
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
    const [plan, log] = await Promise.all([buildPushPlan(site, sku), readPushLog({ sku, limit: 20 })]);
    return NextResponse.json({
      plan,
      canPush: canPush(user.access),
      logReady: log.ready,
      log: log.rows.filter((r) => r.site === site),
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canPush(user.access)) return NextResponse.json({ error: "Only owners and admins can push to the marketplaces." }, { status: 403 });
  const body = (await request.json().catch(() => null)) as {
    action?: string;
    id?: string;
    assetId?: string;
    sku?: string;
    site?: string;
    fields?: unknown;
    seen?: Record<string, unknown>;
  } | null;
  const who = { id: user.id, name: user.email ?? "FMG staff" };
  try {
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
    if (body?.action !== "push") return NextResponse.json({ error: "Send an action: push, image or undo." }, { status: 400 });
    const fields = (Array.isArray(body.fields) ? body.fields : []).filter((f): f is PushField => PUSH_FIELDS.includes(f as PushField));
    if (!body.sku || !isSite(body.site)) return NextResponse.json({ error: "Send a sku and a site (markettime or faire)." }, { status: 400 });
    return NextResponse.json(await pushToListing({ site: body.site, sku: body.sku, fields, seen: body.seen ?? {}, user: who }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 409 });
  }
}
