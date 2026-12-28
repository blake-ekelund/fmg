import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { resolveSystemSenderUserId } from "@/lib/email/systemSender";
import { getAccessTokenForUser } from "@/lib/email/tokens";
import { dispatchEmail } from "@/lib/email/dispatch";
import { resendConfigured, resolveSender } from "@/lib/email/sender";
import { supabaseServer } from "@/lib/supabaseServer";
import { dayText, daysUntil, fmgToday, openWork, reminderMarks, type KeyDateRule, type Occurrence } from "@/lib/keyDates";
import { ensureTasks, loadKeyDates, markReminded } from "@/lib/keyDatesStore";

export const runtime = "nodejs";
export const maxDuration = 120;

/**
 * GET /api/cron/key-dates
 *
 * Each morning at 7 AM Central: put key dates whose start-by date has arrived
 * on the Task List, then (weekdays) email the owner of each one that just
 * started or is 30, 14, 7, 3, 1 or 0 days from due. One email per person.
 *
 * A key date with no owner, or whose owner matches no staff mailbox, goes to
 * the owner-role accounts, and once late it goes every weekday. A late one
 * with an owner is already in their overdue-tasks email, so it isn't repeated.
 *
 * Fires at 12:00 and 13:00 UTC so daylight saving never skips a morning.
 * Auth: Vercel cron (Bearer CRON_SECRET), or an owner / admin. `?dry=1`
 * reports without creating or sending; `?force=1` runs off-hour.
 */

const TZ = "America/Chicago";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Item = { rule: KeyDateRule; o: Occurrence; marks: string[]; sent: string[] };
type Person = { name: string; emails: string[] };

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!(secret && request.headers.get("authorization") === `Bearer ${secret}`)) {
    const user = await requireInternalUser(request);
    if (user?.access !== "owner" && user?.access !== "admin") return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const params = new URL(request.url).searchParams;
  const dry = params.get("dry") === "1";
  const force = params.get("force") === "1";
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hour12: false }).format(now)) % 24;
  if (!dry && !force && hour !== 7) return NextResponse.json({ skipped: true, hour });

  try {
    const today = fmgToday(now);
    const created = dry ? [] : await ensureTasks(today);
    const weekday = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" }).format(now);
    if (!dry && !force && (weekday === "Sat" || weekday === "Sun")) return NextResponse.json({ created, skipped: "weekend emails" });

    const data = await loadKeyDates();
    if (!data) return NextResponse.json({ ready: false });

    const { data: profiles, error } = await supabaseServer.from("profiles").select("first_name, email, access");
    if (error) throw new Error(error.message);
    const staff = new Map<string, Person>();
    const leads: Person = { name: "team", emails: [] };
    for (const p of (profiles ?? []) as { first_name: string | null; email: string | null; access: string | null }[]) {
      const email = p.email?.trim();
      if (!email || !p.access || p.access === "rep") continue;
      if (p.access === "owner" && !leads.emails.includes(email)) leads.emails.push(email);
      const name = p.first_name?.trim();
      if (!name) continue;
      const entry = staff.get(name.toLowerCase()) ?? { name, emails: [] };
      if (!entry.emails.includes(email)) entry.emails.push(email);
      staff.set(name.toLowerCase(), entry);
    }

    const byPerson = new Map<Person, Item[]>();
    for (const rule of data.rules) {
      for (const o of openWork(rule, data.runs, today)) {
        const person = staff.get(rule.owner?.trim().toLowerCase() ?? "") ?? leads;
        const sent = data.runs.find((r) => r.key_date_id === rule.id && r.year === o.year)?.reminded ?? [];
        const marks = reminderMarks(o, today).filter((m) => person === leads || !m.startsWith("late:"));
        if (!marks.some((m) => !sent.includes(m))) continue;
        // Late and owned: the overdue-tasks email has it.
        if (person !== leads && o.due < today) continue;
        byPerson.set(person, [...(byPerson.get(person) ?? []), { rule, o, marks, sent }]);
      }
    }
    const plan = [...byPerson].filter(([p]) => p.emails.length);
    if (dry) {
      return NextResponse.json({
        dry: true,
        today,
        emails: plan.map(([p, items]) => ({ to: p.emails, items: items.map((i) => `${i.rule.name} due ${i.o.due}`) })),
      });
    }
    if (!plan.length) return NextResponse.json({ created, sent: 0 });

    const sender = resendConfigured() ? resolveSender({ fromName: "FMG Key Dates" }) : null;
    let accessToken: string | null = null;
    if (!sender) {
      const id = await resolveSystemSenderUserId();
      if (!id) throw new Error("No way to send: Resend isn't configured and no Outlook mailbox is connected.");
      ({ accessToken } = await getAccessTokenForUser(id));
    }

    let sent = 0;
    const failed: string[] = [];
    for (const [person, items] of plan) {
      items.sort((a, b) => a.o.due.localeCompare(b.o.due));
      const first = items[0];
      try {
        await dispatchEmail({
          sender,
          accessToken,
          input: {
            subject: items.length === 1 ? `${first.rule.name}: ${dueText(first.o, today)}` : `${items.length} key dates need attention`,
            bodyHtml: html(person, items, today),
            to: person.emails.map((address) => ({ address, name: person.name })),
          },
        });
        sent += 1;
        for (const i of items) {
          // Only today's "late" mark is worth keeping.
          const keep = i.sent.filter((m) => !m.startsWith("late:"));
          await markReminded(i.rule.id, i.o.year, [...new Set([...keep, ...i.marks])]);
        }
      } catch (e) {
        failed.push(`${person.name}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return NextResponse.json({ created, sent, failed }, { status: failed.length && !sent ? 500 : 200 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

function dueText(o: Occurrence, today: string): string {
  const n = daysUntil(today, o.due);
  if (n < 0) return `${-n} day${n === -1 ? "" : "s"} late`;
  return n === 0 ? "due today" : n === 1 ? "due tomorrow" : `due ${dayText(o.due, today)}, in ${n} days`;
}

function html(person: Person, items: Item[], today: string): string {
  const origin = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/$/, "") || "https://app.fragrancemarketinggroup.com";
  const rows = items
    .map(
      ({ rule, o }) =>
        `<tr><td style="padding:10px 12px 10px 0;border-bottom:1px solid #eee;font-size:14px;color:#111;"><strong>${esc(rule.name)}</strong>` +
        `<br><span style="font-size:13px;color:#666;">${esc(rule.section)}${rule.owner ? ` · ${esc(rule.owner)}` : " · no owner yet"}${o.tentative ? " · date not confirmed" : ""}</span></td>` +
        `<td style="padding:10px 0;border-bottom:1px solid #eee;font-size:13px;color:${daysUntil(today, o.due) <= 7 ? "#b91c1c" : "#444"};text-align:right;">${esc(dueText(o, today))}</td></tr>`,
    )
    .join("");
  return `<div style="font-family:Arial,Helvetica,sans-serif;color:#111;max-width:640px;">
  <h2 style="margin:0 0 4px;font-size:18px;">Good morning, ${esc(person.name)}</h2>
  <p style="margin:0 0 14px;color:#555;font-size:14px;">Key dates that need attention:</p>
  <table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;border-collapse:collapse;">${rows}</table>
  <p style="margin:20px 0 0;"><a href="${origin}/key-dates" style="display:inline-block;background:#111827;color:#fff;text-decoration:none;font-size:14px;font-weight:600;padding:10px 16px;border-radius:8px;">Open Key Dates</a></p>
</div>`;
}
