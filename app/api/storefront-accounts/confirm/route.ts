import { NextResponse } from "next/server";
import { isStorefrontRequest } from "@/lib/storefrontSecret";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { confirmAccount } from "@/lib/wholesaleOnboarding";

export const runtime = "nodejs";

/**
 * POST /api/storefront-accounts/confirm  { profile_id, answer: "match" | "new" }
 *
 * The buyer's answer to "Is this you?". "match" links the account to the
 * customer FMG finds (re-matched here — the store never names a customer),
 * approves it and loads its known ship-to addresses; "new" marks it new so
 * Julie approves it and creates the Fishbowl customer. Store-only.
 */
export async function POST(request: Request) {
  if (!isStorefrontRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const body = (await request.json().catch(() => null)) as { profile_id?: string; answer?: string } | null;
  if (!body?.profile_id || (body.answer !== "match" && body.answer !== "new")) {
    return NextResponse.json({ error: 'Send { profile_id, answer: "match" | "new" }.' }, { status: 400 });
  }
  try {
    return NextResponse.json(await confirmAccount(admin, body.profile_id, body.answer));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
