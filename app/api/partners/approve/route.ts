import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { wholesalePortalAdmin } from "@/lib/wholesalePortal";
import {
  approveNewAccount,
  compareWithFishbowl,
  linkWithUpdates,
  previewNewCustomer,
} from "@/lib/wholesaleApproval";
import { UPDATABLE_FIELDS, type CompareField } from "@/lib/fishbowlCustomerDiff";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET  /api/partners/approve?id=…  → what approving would create: the
 *      Fishbowl customer name, the territory it gets and why, the addresses.
 * GET  /api/partners/approve?id=…&compare=NAME → how the account's sign-up
 *      differs from that Fishbowl customer ({ diffs }).
 * POST /api/partners/approve { id }  → create the Fishbowl customer, approve +
 *      link the account, push its waiting orders.
 * POST /api/partners/approve { id, link: { id, name }, updates?: [...] } →
 *      the shop IS that Fishbowl customer (the buyer's claim, or one Julie
 *      picked): link, approve, push its waiting orders, then send the picked
 *      sign-up fields (buyer, email, phone, address) to Fishbowl.
 */
export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const params = new URL(request.url).searchParams;
  const id = params.get("id");
  if (!id) return NextResponse.json({ error: "id is required." }, { status: 400 });
  const compare = params.get("compare")?.trim();
  try {
    if (compare) return NextResponse.json({ diffs: await compareWithFishbowl(admin, id, compare) });
    return NextResponse.json(await previewNewCustomer(admin, id));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const admin = wholesalePortalAdmin();
  if (!admin) return NextResponse.json({ error: "Supabase isn't connected." }, { status: 500 });
  const body = (await request.json().catch(() => null)) as {
    id?: string;
    link?: { id?: string | null; name?: string };
    updates?: unknown;
  } | null;
  if (!body?.id) return NextResponse.json({ error: "id is required." }, { status: 400 });
  const by = user.email ?? user.id;

  try {
    if (!body.link) {
      return NextResponse.json(await approveNewAccount(admin, body.id, by));
    }
    const name = body.link.name?.trim();
    if (!name) return NextResponse.json({ error: "Pick a Fishbowl customer to link." }, { status: 400 });
    const updates = (Array.isArray(body.updates) ? body.updates : []).filter((f): f is CompareField =>
      UPDATABLE_FIELDS.includes(f as CompareField),
    );
    return NextResponse.json(
      await linkWithUpdates(admin, body.id, { id: body.link.id ? String(body.link.id) : null, name }, updates, by),
    );
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
