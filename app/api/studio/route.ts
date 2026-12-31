import { NextResponse } from "next/server";
import type { UserRole } from "@/components/UserContext";
import { requireInternalUser } from "@/lib/email/server-auth";
import { brands, choice, field, object, StudioError, type Brand } from "@/lib/studio/design";
import { checkAccess, listDesigns, readVersion, recordView, validId, writeDesign } from "@/lib/studio/store";
import { pages, websiteSource } from "@/lib/studio/website";
import { transfer } from "@/lib/studio/transfer";

async function handle(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) throw new StudioError("Please sign in to FMG.", 401);
  checkAccess(user.access);
  if (request.method === "GET") {
    const q = new URL(request.url).searchParams;
    if (q.has("brand")) {
      const brand = choice(q.get("brand"), Object.keys(brands) as Brand[]);
      return q.has("page") ? websiteSource(brand, field(q.get("page"), 80, "Page")) : pages(brand);
    }
    if (!q.has("id")) return listDesigns();
    const id = validId(q.get("id"));
    if (q.has("revision")) {
      const n = Number(q.get("revision"));
      if (!Number.isSafeInteger(n) || n < 1) throw new StudioError("Invalid version.");
      return readVersion(id, n);
    }
    return recordView(id);
  }
  const raw = await request.text();
  if (raw.length > 200000) throw new StudioError("Design is too large.", 413);
  const body = object(JSON.parse(raw));
  if (body.action === "transfer") return { href: await transfer(validId(body.id), body.revision, user.id) };
  return writeDesign(body, { userId: user.id, role: user.access as UserRole, sage: false });
}
async function respond(request: Request) {
  try {
    return NextResponse.json(await handle(request), { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    if (e instanceof StudioError) return NextResponse.json({ error: e.message }, { status: e.status });
    if (e instanceof SyntaxError) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
    return NextResponse.json({ error: "Studio is temporarily unavailable. Try again." }, { status: 503 });
  }
}
export const GET = respond;
export const POST = respond;
