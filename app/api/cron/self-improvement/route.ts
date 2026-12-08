import { NextResponse } from "next/server";
import { runDailyReview } from "@/lib/selfImprovement";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET /api/cron/self-improvement, once a day (vercel.json).
 *
 * Reads where the portal fell short over the last two weeks (Sage questions
 * that went unanswered or were marked not helpful, open bug reports, the
 * pages people ask about most) and files a few ideas on /self-improvement
 * for an owner or admin to approve or dismiss. It changes nothing else.
 * See lib/selfImprovement.ts. Cron only (CRON_SECRET); people use the
 * "Review now" button on the page.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret || (request.headers.get("authorization") ?? "") !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const result = await runDailyReview();
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
