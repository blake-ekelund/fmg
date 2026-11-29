import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { canApprovePlan, getPlan, keyDatesBetween, monthKey, monthLabel, patchItems, setApproval } from "@/lib/marketingPlan";

export const runtime = "nodejs";

/**
 * The monthly marketing plan.
 *
 *   GET   ?month=YYYY-MM | this | next (default next) — the plan for that
 *         month (null when there isn't one yet), its key dates, and whether
 *         the caller may approve it.
 *   PATCH { month, action }
 *           approve / reopen  — owner or admin only.
 *           item              — { id, status?, title?, detail?, date?, remove? }
 *                               tick an item off, edit it, or remove it.
 *
 * Plans are written by Sage (lib/assistant/helpTools.ts); this route is the
 * page's and the dashboard card's window onto them.
 */

const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return `${month.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`;
};

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const month = monthKey(new URL(request.url).searchParams.get("month"));
  try {
    const { ready, plan } = await getPlan(month);
    return NextResponse.json(
      {
        ready,
        month,
        monthLabel: monthLabel(month),
        plan,
        keyDates: keyDatesBetween(month, lastDay(month)),
        canApprove: canApprovePlan(user.access),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't load the plan." }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as {
    month?: string;
    action?: string;
    item?: { id?: string; status?: unknown; title?: unknown; detail?: unknown; date?: unknown; remove?: boolean };
  };
  const month = monthKey(body.month);
  try {
    if (body.action === "approve" || body.action === "reopen") {
      if (!canApprovePlan(user.access)) {
        return NextResponse.json({ error: "Only an owner or admin can approve the plan." }, { status: 403 });
      }
      const { ready, plan } = await setApproval(month, body.action === "approve", user.id);
      if (!ready || !plan) return NextResponse.json({ error: "There is no plan for that month." }, { status: 404 });
      return NextResponse.json({ plan });
    }
    if (body.action === "item" && body.item?.id) {
      const { plan, changed } = await patchItems(month, [{ ...body.item, id: body.item.id }]);
      if (!plan || !changed) return NextResponse.json({ error: "That item is no longer in the plan." }, { status: 404 });
      return NextResponse.json({ plan });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't update the plan." }, { status: 500 });
  }
}
