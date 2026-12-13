import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { runRecurringTasks } from "@/lib/recurringTasksStore";

export const runtime = "nodejs";

/**
 * GET /api/cron/recurring-tasks
 *
 * Daily in vercel.json (early morning Central): adds the task for every
 * repeating-task rule that lands today (Task List → Repeating). Safe to run
 * more than once a day, and a missed day is caught up on the next run. Staff
 * can also trigger it by hand.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  const isCronCall = !!cronSecret && auth === `Bearer ${cronSecret}`;
  if (!isCronCall) {
    const user = await requireInternalUser(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // "Today" in Central time: a task due on the 1st should appear on the 1st in Minnesota.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  try {
    return NextResponse.json({ today, ...(await runRecurringTasks(today)) });
  } catch (e) {
    console.error("[recurring-tasks]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
