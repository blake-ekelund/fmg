import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { rateSageUsage } from "@/lib/assistant/sageUsage";

export const runtime = "nodejs";

/**
 * POST /api/help/feedback — thumbs up / down on one of Sage's answers.
 *
 * Body: { id: string, rating: 1 | -1 } where id is the usage id the assistant
 * route sent with that answer. A person can only rate their own questions.
 */
export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { id?: unknown; rating?: unknown };
  const id = typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id) ? body.id : "";
  const rating = body.rating === 1 || body.rating === -1 ? body.rating : null;
  if (!id || !rating) return NextResponse.json({ error: "id and rating (1 or -1) are required." }, { status: 400 });

  const ok = await rateSageUsage(user.id, id, rating);
  return NextResponse.json({ ok });
}
