import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { adapterFor } from "@/lib/imports/adapters";
import { applyBatch, cardFor, getBatch, mayAct } from "@/lib/imports/store";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * POST /api/imports/:id/apply — make the changes of an import Sage proposed. Only ever called by the person clicking Apply on the card in the chat; Sage has no way to call it.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  try {
    const batch = await getBatch((await params).id);
    if (!batch) return NextResponse.json({ error: "That import wasn't found. Send the file to Sage again." }, { status: 404 });
    const denied = mayAct(batch, user);
    if (denied) return NextResponse.json({ error: denied }, { status: 403 });
    const done = await applyBatch(batch, user.id);
    return NextResponse.json({ card: cardFor(done, adapterFor(done.kind)!) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "That didn't go through. Please try again." }, { status: 400 });
  }
}
