import { NextResponse } from "next/server";
import { resolvePortalAgency } from "@/lib/email/server-auth";
import { loadLatestAr } from "@/lib/arAgingStore";

export const runtime = "nodejs";

/**
 * GET /api/portal/ar → what the rep's own customers owe, by age.
 *
 * From the newest A/R aging upload on /accounting/ar. A line reaches a rep
 * only when its QuickBooks customer matched an FMG customer in the rep's
 * agency: unmatched lines and other agencies' customers are never sent. Lines
 * with nothing owed (zero or a credit balance) are left out.
 */
export async function GET(request: Request) {
  const rep = await resolvePortalAgency(request);
  if (!rep) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const agency = String(rep.agencyCode);
  try {
    const snap = await loadLatestAr();
    const rows = snap.rows
      .filter((r) => r.customerid && r.agency === agency && r.total > 0)
      .map((r) => ({ name: r.name, customerid: r.customerid, current: r.current, d1_30: r.d1_30, d31_60: r.d31_60, d61_90: r.d61_90, d90_plus: r.d90_plus, total: r.total }));
    return NextResponse.json({ asOf: snap.upload?.asOf ?? null, rows });
  } catch (e) {
    console.error("[portal/ar]", e);
    return NextResponse.json({ error: "Couldn't load balances. Refresh the page to try again." }, { status: 500 });
  }
}
