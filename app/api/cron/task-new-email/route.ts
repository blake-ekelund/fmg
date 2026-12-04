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
 * GET /api/cron/task-new-email
 *
 * Every three hours, email each team member the tasks that were added to
 * their list since the last run: one message per person. Nobody with nothing
 * new hears anything.
 *
 * "New" means the task has never been emailed about (tasks.notified_at is
 * empty, migration 20261204090000), so a task is mentioned exactly once
 * however the schedule drifts. Left out, and quietly marked as handled:
 *   - tasks the owner added for themselves (they already know),
 *   - tasks already Done,
 *   - tasks with no owner, or an owner that matches no staff profile
 *     (reported in the response as `unmatched`).
 * Only tasks from the last two days are considered, so a long outage can't
 * turn into a flood.
 *
 * Tasks are owned by first name (lib/team-owners), so the recipient is every
 * staff profile (a role that isn't "rep") whose first_name matches the task's
 * owner, case-insensitively. Same sender as the morning overdue email:
 * Resend as "FMG Tasks", falling back to the Outlook system mailbox.
 *
 * Auth: Vercel cron (Bearer CRON_SECRET) or a signed-in user. `?dry=1` reports
 * who would be emailed without sending or marking anything.
 */

const LOOKBACK_HOURS = 48;
const MAX_LISTED = 25;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function prettyDate(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

type TaskRow = {
  id: string;
  name: string;
  owner: string | null;
  due_date: string | null;
  priority: string | null;
  status: string | null;
  completed: boolean | null;
  created_by: string | null;
};
type ProfileRow = { id: string; first_name: string | null; email: string | null; access: string | null };
type Listed = TaskRow & { addedBy: string | null };

export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  const auth = request.headers.get("authorization") ?? "";
  const isCron = !!cronSecret && auth === `Bearer ${cronSecret}`;
  if (!isCron) {
    const user = await requireInternalUser(request);
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const dry = new URL(request.url).searchParams.get("dry") === "1";

  const since = new Date(Date.now() - LOOKBACK_HOURS * 3_600_000).toISOString();
  const { data: taskData, error: taskError } = await supabaseServer
    .from("tasks")
    .select("id, name, owner, due_date, priority, status, completed, created_by")
    .is("notified_at", null)
    .gte("created_at", since)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true })
    .limit(1000);
  if (taskError) {
    // Columns not there yet: say so instead of failing every three hours.
    if (/notified_at|created_by|schema cache/i.test(taskError.message)) {
      return NextResponse.json({ ready: false, sent: 0, note: "Run the database update (db push) to switch on new-task emails." });
    }
    return NextResponse.json({ error: taskError.message }, { status: 500 });
  }
  const tasks = (taskData ?? []) as TaskRow[];
  if (tasks.length === 0) return NextResponse.json({ sent: 0, new: 0 });

  const { data: profData, error: profError } = await supabaseServer.from("profiles").select("id, first_name, email, access");
  if (profError) return NextResponse.json({ error: profError.message }, { status: 500 });
  const profiles = (profData ?? []) as ProfileRow[];

  // first name (lowercased) → staff mailboxes with that name
  const mailboxes = new Map<string, { name: string; emails: string[] }>();
  const nameById = new Map<string, string>();
  for (const p of profiles) {
    const name = p.first_name?.trim();
    if (name) nameById.set(p.id, name);
    const email = p.email?.trim();
    if (!name || !email || !p.access || p.access === "rep") continue;
    const entry = mailboxes.get(name.toLowerCase()) ?? { name, emails: [] };
    if (!entry.emails.includes(email)) entry.emails.push(email);
    mailboxes.set(name.toLowerCase(), entry);
  }

  const byOwner = new Map<string, Listed[]>();
  const unmatched: string[] = [];
  const quiet: string[] = []; // handled without an email
  for (const t of tasks) {
    const key = t.owner?.trim().toLowerCase() ?? "";
    const addedBy = t.created_by ? (nameById.get(t.created_by) ?? null) : null;
    if (t.completed || t.status === "done") quiet.push(t.id);
    else if (!key || !mailboxes.has(key)) {
      unmatched.push(t.name);
      quiet.push(t.id);
    } else if (addedBy && addedBy.toLowerCase() === key) quiet.push(t.id);
    else byOwner.set(key, [...(byOwner.get(key) ?? []), { ...t, addedBy }]);
  }

  const plan = [...byOwner.entries()].map(([key, list]) => ({
    owner: mailboxes.get(key)!.name,
    emails: mailboxes.get(key)!.emails,
    tasks: list,
  }));

  if (dry) {
    return NextResponse.json({
      dry: true,
      new: tasks.length,
      via: resendConfigured() ? "resend" : "outlook",
      recipients: plan.map((p) => ({ owner: p.owner, emails: p.emails, tasks: p.tasks.map((t) => ({ name: t.name, added_by: t.addedBy })) })),
      own_or_done: quiet.length - unmatched.length,
      unmatched,
    });
  }

  const mark = async (ids: string[], at: string | null) => {
    if (!ids.length) return;
    const { error } = await supabaseServer.from("tasks").update({ notified_at: at }).in("id", ids);
    if (error) throw new Error(error.message);
  };
  const now = new Date().toISOString();
  await mark(quiet, now);
  if (plan.length === 0) return NextResponse.json({ sent: 0, new: tasks.length, unmatched });

  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "") || "https://app.fragrancemarketinggroup.com";

  // Resend first; an Outlook mailbox only when Resend isn't set up.
  const sender = resendConfigured() ? resolveSender({ fromName: "FMG Tasks" }) : null;
  let accessToken: string | null = null;
  if (!sender) {
    const senderUserId = await resolveSystemSenderUserId();
    if (!senderUserId) {
      return NextResponse.json({ error: "No way to send: Resend isn't configured and no Outlook mailbox is connected." }, { status: 500 });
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
    const ids = p.tasks.map((t) => t.id);
    try {
      // Marked first, so a run that overlaps this one can't send it twice;
      // put back if the send fails, so the next run tries again.
      await mark(ids, now);
      try {
        await dispatchEmail({
          sender,
          accessToken,
          input: {
            subject: n === 1 ? `New task: ${p.tasks[0].name}`.slice(0, 150) : `${n} new tasks on your list`,
            bodyHtml: buildHtml(p.owner, p.tasks, origin),
            to: p.emails.map((address) => ({ address, name: p.owner })),
          },
        });
        sent += 1;
      } catch (e) {
        await mark(ids, null).catch(() => {});
        throw e;
      }
    } catch (e) {
      // One bad mailbox must not stop the rest of the team's emails.
      failed.push({ owner: p.owner, error: e instanceof Error ? e.message : String(e) });
    }
  }

  return NextResponse.json({ sent, new: tasks.length, failed, unmatched }, { status: failed.length && !sent ? 500 : 200 });
}

function buildHtml(owner: string, tasks: Listed[], origin: string): string {
  const link = `${origin}/task-list?owner=${encodeURIComponent(owner)}`;
  const rows = tasks
    .slice(0, MAX_LISTED)
    .map((t) => {
      const priority = t.priority === "High" ? ` <span style="color:#b91c1c;font-weight:600;">· High</span>` : "";
      const by = t.addedBy ? `Added by ${esc(t.addedBy)}` : "Added automatically";
      const due = t.due_date ? `Due ${prettyDate(t.due_date)}` : "No due date";
      return (
        `<tr>` +
        `<td style="padding:8px 12px 8px 0;border-bottom:1px solid #eee;font-size:14px;color:#111;"><a href="${origin}/task-list/${t.id}" style="color:#111;">${esc(t.name)}</a>${priority}` +
        `<div style="font-size:12px;color:#888;margin-top:2px;">${by}</div></td>` +
        `<td style="padding:8px 0;border-bottom:1px solid #eee;font-size:13px;color:#555;white-space:nowrap;text-align:right;vertical-align:top;">${due}</td>` +
        `</tr>`
      );
    })
    .join("");
  const more =
    tasks.length > MAX_LISTED ? `<p style="margin:10px 0 0;font-size:13px;color:#666;">…and ${tasks.length - MAX_LISTED} more.</p>` : "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:640px;">
  <h2 style="margin:0 0 4px;font-size:18px;">Hi ${esc(owner)}</h2>
  <p style="margin:0 0 14px;color:#555;font-size:14px;">${tasks.length === 1 ? "A new task was" : `${tasks.length} new tasks were`} added to your list.</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">${rows}</table>
  ${more}
  <p style="margin:20px 0 0;">
    <a href="${link}" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 16px;border-radius:8px;">Open my tasks</a>
  </p>
  <p style="margin:16px 0 0;font-size:12px;color:#888;">Sent every three hours, only when something new was added for you.</p>
</div>`;
}
