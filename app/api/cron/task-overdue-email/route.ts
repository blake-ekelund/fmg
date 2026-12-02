import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { resolveSystemSenderUserId } from "@/lib/email/systemSender";
import { getAccessTokenForUser } from "@/lib/email/tokens";
import { dispatchEmail } from "@/lib/email/dispatch";
import { resendConfigured, resolveSender } from "@/lib/email/sender";
import { supabaseServer } from "@/lib/supabaseServer";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * GET /api/cron/task-overdue-email
 *
 * Each weekday morning, email every team member who has overdue tasks: one message
 * per person listing their own overdue tasks (due date passed, not Done),
 * oldest first, with a link to the Task List. Nobody with a clean list hears
 * anything.
 *
 * Tasks are owned by first name (lib/team-owners), so the recipient is every
 * staff profile (a role that isn't "rep") whose first_name matches the task's
 * owner, case-insensitively. Tasks with no owner, or an owner that matches no
 * staff profile, are reported in the response as `unmatched` and not emailed.
 *
 * The schedule fires at 12:00 and 13:00 UTC, Monday to Friday; only the run
 * that lands on 7 AM Central sends, so daylight saving never doubles or skips
 * a morning. Weekends are skipped (checked here too, in Central time); tasks
 * that go overdue over a weekend are in Monday's email.
 *
 * Sent through Resend from the company sending domain as "FMG Tasks" (the
 * same route report emails take), so it doesn't depend on anyone's Outlook
 * mailbox staying connected. If Resend isn't configured it falls back to the
 * designated Outlook system mailbox.
 *
 * Auth: Vercel cron (Bearer CRON_SECRET) or a signed-in user. `?dry=1` reports
 * who would be emailed without sending; `?force=1` sends off-hour.
 */

const TZ = "America/Chicago";
const SEND_HOUR = 7; // 7 AM Central
const MAX_LISTED = 25;

function hourInTz(tz: string): number {
  const h = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", hour12: false }).format(new Date());
  return Number(h) % 24;
}

function isWeekendInTz(tz: string): boolean {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short" }).format(new Date());
  return day === "Sat" || day === "Sun";
}

/** Today as yyyy-mm-dd in the business timezone (en-CA formats that way). */
function todayInTz(tz: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(),
  );
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function daysBetween(fromYmd: string, toYmd: string): number {
  return Math.round((Date.parse(`${toYmd}T00:00:00Z`) - Date.parse(`${fromYmd}T00:00:00Z`)) / 86_400_000);
}

function prettyDate(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

type TaskRow = { id: string; name: string; owner: string | null; due_date: string; priority: string | null };
type ProfileRow = { first_name: string | null; email: string | null; access: string | null };

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  const isCron = !!cronSecret && auth === `Bearer ${cronSecret}`;
  if (!isCron) {
    const user = await requireInternalUser(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(request.url);
  const dry = url.searchParams.get("dry") === "1";
  const force = url.searchParams.get("force") === "1";

  if (!dry && !force && hourInTz(TZ) !== SEND_HOUR) {
    return NextResponse.json({ skipped: true, hour: hourInTz(TZ), tz: TZ });
  }
  if (!dry && !force && isWeekendInTz(TZ)) {
    return NextResponse.json({ skipped: true, reason: "weekend", tz: TZ });
  }

  const today = todayInTz(TZ);

  // Overdue = due before today and not Done (a missing status counts as To Do).
  const { data: taskData, error: taskError } = await supabaseServer
    .from("tasks")
    .select("id, name, owner, due_date, priority")
    .or("status.is.null,status.neq.done")
    .not("due_date", "is", null)
    .lt("due_date", today)
    .order("due_date", { ascending: true })
    .limit(2000);
  if (taskError) return NextResponse.json({ error: taskError.message }, { status: 500 });
  const tasks = (taskData ?? []) as TaskRow[];
  if (tasks.length === 0) return NextResponse.json({ sent: 0, overdue: 0 });

  const { data: profData, error: profError } = await supabaseServer
    .from("profiles")
    .select("first_name, email, access");
  if (profError) return NextResponse.json({ error: profError.message }, { status: 500 });

  // first name (lowercased) → staff mailboxes with that name
  const mailboxes = new Map<string, { name: string; emails: string[] }>();
  for (const p of (profData ?? []) as ProfileRow[]) {
    const name = p.first_name?.trim();
    const email = p.email?.trim();
    if (!name || !email || !p.access || p.access === "rep") continue;
    const entry = mailboxes.get(name.toLowerCase()) ?? { name, emails: [] };
    if (!entry.emails.includes(email)) entry.emails.push(email);
    mailboxes.set(name.toLowerCase(), entry);
  }

  const byOwner = new Map<string, TaskRow[]>();
  const unmatched: string[] = [];
  for (const t of tasks) {
    const key = t.owner?.trim().toLowerCase() ?? "";
    if (!key || !mailboxes.has(key)) {
      unmatched.push(t.name);
      continue;
    }
    byOwner.set(key, [...(byOwner.get(key) ?? []), t]);
  }

  const plan = [...byOwner.entries()].map(([key, list]) => ({
    owner: mailboxes.get(key)!.name,
    emails: mailboxes.get(key)!.emails,
    tasks: list,
  }));

  if (dry) {
    return NextResponse.json({
      dry: true,
      today,
      overdue: tasks.length,
      via: resendConfigured() ? "resend" : "outlook",
      from: resendConfigured() ? resolveSender({ fromName: "FMG Tasks" }).from : null,
      recipients: plan.map((p) => ({ owner: p.owner, emails: p.emails, count: p.tasks.length })),
      unmatched,
    });
  }
  if (plan.length === 0) return NextResponse.json({ sent: 0, overdue: tasks.length, unmatched });

  const origin =
    (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "") || "https://app.fragrancemarketinggroup.com";

  // Resend first; an Outlook mailbox only when Resend isn't set up.
  const sender = resendConfigured() ? resolveSender({ fromName: "FMG Tasks" }) : null;
  let accessToken: string | null = null;
  if (!sender) {
    const senderUserId = await resolveSystemSenderUserId();
    if (!senderUserId) {
      return NextResponse.json(
        { error: "No way to send: Resend isn't configured and no Outlook mailbox is connected." },
        { status: 500 },
      );
    }
    try {
      ({ accessToken } = await getAccessTokenForUser(senderUserId));
    } catch (e) {
      return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
    }
  }

  let sent = 0;
  const failed: { owner: string; error: string }[] = [];
  for (const p of plan) {
    const n = p.tasks.length;
    try {
      await dispatchEmail({
        sender,
        accessToken,
        input: {
          subject: `${n} overdue task${n === 1 ? "" : "s"} on your list`,
          bodyHtml: buildHtml(p.owner, p.tasks, today, origin),
          to: p.emails.map((address) => ({ address, name: p.owner })),
        },
      });
      sent += 1;
    } catch (e) {
      // One bad mailbox must not stop the rest of the team's reminders.
      failed.push({ owner: p.owner, error: e instanceof Error ? e.message : String(e) });
    }
  }

  return NextResponse.json({ sent, overdue: tasks.length, failed, unmatched }, { status: failed.length && !sent ? 500 : 200 });
}

function buildHtml(owner: string, tasks: TaskRow[], today: string, origin: string): string {
  const link = `${origin}/task-list?filter=overdue&owner=${encodeURIComponent(owner)}`;
  const rows = tasks
    .slice(0, MAX_LISTED)
    .map((t) => {
      const late = daysBetween(t.due_date, today);
      const priority = t.priority === "High" ? ` <span style="color:#b91c1c;font-weight:600;">· High</span>` : "";
      return (
        `<tr>` +
        `<td style="padding:8px 12px 8px 0;border-bottom:1px solid #eee;font-size:14px;color:#111;"><a href="${origin}/task-list/${t.id}" style="color:#111;">${esc(t.name)}</a>${priority}</td>` +
        `<td style="padding:8px 0;border-bottom:1px solid #eee;font-size:13px;color:#b91c1c;white-space:nowrap;text-align:right;">` +
        `Due ${prettyDate(t.due_date)} · ${late} day${late === 1 ? "" : "s"} late</td>` +
        `</tr>`
      );
    })
    .join("");
  const more =
    tasks.length > MAX_LISTED
      ? `<p style="margin:10px 0 0;font-size:13px;color:#666;">…and ${tasks.length - MAX_LISTED} more.</p>`
      : "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:640px;">
  <h2 style="margin:0 0 4px;font-size:18px;">Good morning, ${esc(owner)}</h2>
  <p style="margin:0 0 14px;color:#555;font-size:14px;">You have ${tasks.length} overdue task${tasks.length === 1 ? "" : "s"}.</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">${rows}</table>
  ${more}
  <p style="margin:20px 0 0;">
    <a href="${link}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 16px;border-radius:8px;">Open my overdue tasks</a>
  </p>
  <p style="margin:16px 0 0;font-size:12px;color:#888;">Mark a task Done or move its due date and it drops off tomorrow's email.</p>
</div>`;
}
