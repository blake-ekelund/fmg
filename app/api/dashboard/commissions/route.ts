import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { markCommissionPaid } from "@/lib/dashboardAccounting";

export const runtime = "nodejs";

/**
 * PATCH /api/dashboard/commissions { taskId }
 *
 * "Mark paid" on the dashboard's Accounting card: completes that month's
 * commission reminder task.
 */
export async function PATCH(request: Request) {
  const user = await requireInternalUser(request);
  if (!user) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { taskId?: string } | null;
  const taskId = typeof body?.taskId === "string" ? body.taskId : "";
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) {
    return NextResponse.json({ error: "expected { taskId }" }, { status: 400 });
  }
  try {
    const ok = await markCommissionPaid(taskId);
    if (!ok) return NextResponse.json({ error: "That reminder wasn't found." }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save." }, { status: 500 });
  }
}
