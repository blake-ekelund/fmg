import { NextResponse } from "next/server";
import { isStorefrontRequest } from "@/lib/storefrontSecret";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import { findMatch, loadProfile, MINIMUM_NEW, MINIMUM_RETURNING } from "@/lib/wholesaleOnboarding";
import { normalizeBusinessName } from "@/lib/customerMatch";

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
        customer: profile.fishbowl_customer ?? profile.claimed_fishbowl_customer ?? null,
        minimum: profile.customer_kind === "returning" ? MINIMUM_RETURNING : MINIMUM_NEW,
        candidate: null,
        // They said "that's us" and Julie hasn't confirmed it yet.
        claimPending: profile.customer_kind === "new" && !!profile.claimed_fishbowl_customer,
      });
    }
    const candidate = await findMatch(admin, body.profile_id);
    // A match on the street address often carries another name (the shop was
    // set up under its owner, an old name, a parent company). The store says
    // so — "we found X at your address, a different name from yours" — so the
    // buyer isn't left wondering why we're asking.
    const nameDiffers =
      !!candidate &&
      normalizeBusinessName(candidate.name) !== normalizeBusinessName(profile.business_name ?? "");
    return NextResponse.json({
      kind: null,
      candidate: candidate
        ? {
            name: candidate.name,
            city: candidate.city,
            state: candidate.state,
            via: candidate.via,
            nameDiffers,
            yourName: profile.business_name,
            // Only for an address match: it's the street the buyer typed, so
            // showing it reveals nothing they didn't give us.
            street: candidate.via === "address" ? candidate.street ?? null : null,
          }
        : null,
      minimum: MINIMUM_NEW,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
