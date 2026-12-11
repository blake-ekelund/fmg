import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canEditCatalog, CATALOG_READ_ONLY_MESSAGE } from "@/lib/catalogAccess";
import { mergeImages } from "@/lib/images/merge";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * POST /api/images/merge — fold duplicate photos (library uploads and product photos) into one.
 *
 *   { keep: "<key>", drop: ["<key>", …] }   keys as the Image Library lists them
 *
 * Everything that shows one of `drop` shows `keep` afterwards; see
 * lib/images/merge.ts. It rewrites saved pages, posts and emails, so
 * view-only roles can't do it.
 */
const MAX = 100;

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  if (!canEditCatalog(user.access)) return NextResponse.json({ error: CATALOG_READ_ONLY_MESSAGE }, { status: 403 });

  const body = (await request.json().catch(() => null)) as { keep?: unknown; drop?: unknown } | null;
  const keep = typeof body?.keep === "string" ? body.keep : "";
  const drop = Array.isArray(body?.drop) ? body.drop.filter((p): p is string => typeof p === "string") : [];
  if (!keep || !drop.length) return NextResponse.json({ error: "Pick the photos to merge and the one to keep." }, { status: 400 });
  if (drop.length > MAX) return NextResponse.json({ error: `Merge up to ${MAX} photos at a time.` }, { status: 400 });

  try {
    return NextResponse.json(await mergeImages({ keep, drop, userId: user.id }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The photos couldn't be merged. Please try again.";
    console.error("[images/merge]", msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
