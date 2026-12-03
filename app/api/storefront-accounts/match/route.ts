import { NextResponse } from "next/server";
import { isStorefrontRequest } from "@/lib/storefrontSecret";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { findMatch, loadProfile, MINIMUM_NEW, MINIMUM_RETURNING } from "@/lib/wholesaleOnboarding";

export const runtime = "nodejs";

/**
 * POST /api/storefront-accounts/match  { profile_id }
 *
 * Called by the Sassy / NI store once a wholesale account has its addresses:
 * is this an existing Fishbowl customer? Returns the one likely match (name +
 * city/state, so the buyer can say "that's us"), or null. Reads the profile
 * and addresses itself. Store-only (Bearer STOREFRONT_NOTIFY_SECRET).
 */
export async function POST(request: Request) {
  if (!isStorefrontRequest(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const body = (await request.json().catch(() => null)) as { profile_id?: string } | null;
  if (!body?.profile_id) return NextResponse.json({ error: "profile_id is required." }, { status: 400 });
  try {
    const profile = await loadProfile(admin, body.profile_id);
    if (!profile) return NextResponse.json({ error: "Account not found." }, { status: 404 });
    // Already answered — say so rather than asking again.
    if (profile.customer_kind) {
      return NextResponse.json({
        kind: profile.customer_kind,
        customer: profile.fishbowl_customer,
        minimum: profile.customer_kind === "returning" ? MINIMUM_RETURNING : MINIMUM_NEW,
        candidate: null,
      });
    }
    const candidate = await findMatch(admin, body.profile_id);
    return NextResponse.json({
      kind: null,
      candidate: candidate
        ? { name: candidate.name, city: candidate.city, state: candidate.state }
        : null,
      minimum: MINIMUM_NEW,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
