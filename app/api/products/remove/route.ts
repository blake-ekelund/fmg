import { NextResponse } from "next/server";
import { requireCatalogEditor } from "@/lib/email/server-auth";
import { checkRemoval, removeProducts } from "@/lib/productRemoval";

export const runtime = "nodejs";
// Each listing is changed and then read back, which can take a while.
export const maxDuration = 300;

/**
 * Archive or delete products together with their MarketTime and Faire listings
 * (lib/productRemoval.ts).
 *
 * POST { action: "check", parts }              where each is listed (reads only)
 * POST { action: "archive" | "delete", parts } up to 5 at a time → { results }
 *
 * Anyone who can edit the catalog can archive. Only owners and admins can delete.
 */
const MAX_CHECK = 500;
const MAX_CHANGE = 5;

export async function POST(request: Request) {
  const { profile, denied } = await requireCatalogEditor(request);
  if (denied) return denied;
  const body = (await request.json().catch(() => null)) as { action?: unknown; parts?: unknown } | null;
  const action = body?.action;
  const parts = [...new Set((Array.isArray(body?.parts) ? body.parts : []).filter((p): p is string => typeof p === "string" && !!p.trim()))];
  if ((action !== "check" && action !== "archive" && action !== "delete") || !parts.length) {
    return NextResponse.json({ error: "Send an action and the part numbers." }, { status: 400 });
  }
  const max = action === "check" ? MAX_CHECK : MAX_CHANGE;
  if (parts.length > max) return NextResponse.json({ error: `Send up to ${max} products at a time.` }, { status: 400 });
  if (action === "delete" && profile.access !== "owner" && profile.access !== "admin") {
    return NextResponse.json({ error: "Only owners and admins can delete products. You can archive them instead." }, { status: 403 });
  }
  try {
    if (action === "check") return NextResponse.json(await checkRemoval(parts));
    return NextResponse.json({ results: await removeProducts(action, parts, { id: profile.id, name: profile.email ?? "FMG staff" }) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 502 });
  }
}
