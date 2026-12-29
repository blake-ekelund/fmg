import { createHash } from "crypto";
import { supabaseServer } from "@/lib/supabaseServer";
import { findMissingPeriods } from "@/lib/amazonSettlement";
import {
  COMMISSION_TASK_PREFIX,
  commissionCycleFor,
  commissionPeriodFromTask,
} from "@/lib/commissionReminder";

/**
 * The dashboard's Accounting card: the money chores that come due on a
 * schedule.
 *
 *   • amazon       settlement periods whose deposit date has arrived (or that
 *                  were skipped) with no entry uploaded on Accounting → Amazon
 *                  Payments — the same list that page shows.
 *   • commissions  the monthly "pay commissions" reminder. It is a real task,
 *                  so it also shows on the task list and the calendar: created
 *                  on the first business day of the month, due the 15th (or the
 *                  business day before), and it stays here until marked paid.
 *   • faire        Faire customer payments (paid orders) not yet ticked
 *                  "entered in QuickBooks".
 */

export type AccountingAmazonItem = {
  label: string;
  expectedDeposit: string;
  kind: "gap" | "due";
};

export type AccountingCommissionItem = {
  taskId: string;
  /** The month the commissions were earned in, e.g. "November 2026". */
  period: string;
  dueDate: string | null;
};

export type AccountingFaire = {
  /** Un-entered customer payments paid in the last RECENT_DAYS. */
  recentCount: number;
  recentTotal: number;
  /** Un-entered customer payments older than that. */
  olderCount: number;
  latestDate: string | null;
};

export type DashboardAccounting = {
  amazon: AccountingAmazonItem[];
  payments: boolean;
  commissions: AccountingCommissionItem[];
  faire: AccountingFaire | null;
};

type Row = Record<string, unknown>;
const RECENT_DAYS = 30;
const missingTable = (msg: string) => /schema cache|does not exist/i.test(msg);

/** FMG's calendar day (US Central), yyyy-mm-dd. */
export function centralToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

async function loadAmazon(today: string): Promise<AccountingAmazonItem[]> {
  const { data, error } = await supabaseServer.from("amazon_settlements").select("start_date, end_date");
  if (error) {
    if (missingTable(error.message)) return [];
    throw new Error(error.message);
  }
  const entries = ((data ?? []) as Row[]).map((r) => ({
    startDate: String(r.start_date ?? ""),
    endDate: String(r.end_date ?? ""),
  }));
  return findMissingPeriods(entries, today)
    .map((p) => ({ label: p.label, expectedDeposit: p.expectedDeposit, kind: p.kind }))
    .sort((a, b) => a.expectedDeposit.localeCompare(b.expectedDeposit));
}

async function loadFaire(today: string): Promise<AccountingFaire | null> {
  // The tick lives on each payment (migration 20261206020000). Until that is
  // applied, fall back to the old per-day ticks in faire_payouts.
  let perPayment = true;
  const rows: Row[] = [];
  // Paged: a response is capped, and paging needs a stable order.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseServer
      .from("faire_payout_orders")
      .select(perPayment ? "display_id, payout_date, net, qbo_entered_at" : "display_id, payout_date, net")
      .order("display_id")
      .range(from, from + 999);
    if (error) {
      if (perPayment && /qbo_entered_at/i.test(error.message)) {
        perPayment = false;
        rows.length = 0;
        from = -1000;
        continue;
      }
      if (missingTable(error.message)) return null;
      throw new Error(error.message);
    }
    rows.push(...((data ?? []) as unknown as Row[]));
    if ((data ?? []).length < 1000) break;
  }
  if (rows.length === 0) return null;

  const enteredDays = new Set<string>();
  if (!perPayment) {
    const { data: ticks, error: tickErr } = await supabaseServer
      .from("faire_payouts")
      .select("payout_date, qbo_entered_at");
    if (tickErr && !missingTable(tickErr.message)) throw new Error(tickErr.message);
    for (const t of (ticks ?? []) as Row[]) if (t.qbo_entered_at) enteredDays.add(String(t.payout_date));
  }

  const cutoff = new Date(new Date(`${today}T00:00:00Z`).getTime() - RECENT_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const out: AccountingFaire = { recentCount: 0, recentTotal: 0, olderCount: 0, latestDate: null };
  for (const r of rows) {
    const day = String(r.payout_date ?? "");
    const net = Number(r.net) || 0;
    if (!day || (perPayment ? !!r.qbo_entered_at : enteredDays.has(day))) continue;
    if (day >= cutoff) {
      out.recentCount += 1;
      out.recentTotal += net;
    } else {
      out.olderCount += 1;
    }
    if (!out.latestDate || day > out.latestDate) out.latestDate = day;
  }
  out.recentTotal = Math.round(out.recentTotal * 100) / 100;
  return out;
}

/** A stable uuid from a task name, so two page loads can't create it twice. */
function taskIdFor(name: string): string {
  const h = createHash("sha1").update(`fmg-commission-task:${name}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/**
 * Make sure this month's "pay commissions" task exists, once the first
 * business day has arrived. Not created after the due date has passed: a
 * month the reminder never covered shouldn't appear as overdue out of nowhere.
 */
async function ensureCommissionTask(today: string): Promise<void> {
  const cycle = commissionCycleFor(today);
  if (today < cycle.startsOn || today > cycle.dueDate) return;

  const { data: existing, error } = await supabaseServer
    .from("tasks")
    .select("id")
    .eq("name", cycle.taskName)
    .limit(1);
  if (error) throw new Error(error.message);
  if (existing?.length) return;

  const { data: owners } = await supabaseServer
    .from("profiles")
    .select("first_name")
    .eq("access", "owner")
    .not("first_name", "is", null)
    .order("first_name")
    .limit(1);
  const owner = ((owners ?? []) as { first_name: string | null }[])[0]?.first_name?.trim() || null;

  const { error: insErr } = await supabaseServer.from("tasks").insert({
    id: taskIdFor(cycle.taskName),
    name: cycle.taskName,
    description: [
      `Rep commissions for ${cycle.periodLabel} are due by ${cycle.dueDate}.`,
      "Commissions are paid by the 15th of the following month, or the business day before when the 15th is a weekend.",
      "Mark this done (or use Mark paid on the dashboard) once they're sent.",
    ].join("\n"),
    owner,
    priority: "High",
    status: "todo",
    due_date: cycle.dueDate,
    completed: false,
    notes: null,
  });
  // 23505 = another request created it in the same moment.
  if (insErr && insErr.code !== "23505") throw new Error(insErr.message);
}

async function loadCommissions(today: string): Promise<AccountingCommissionItem[]> {
  await ensureCommissionTask(today);
  const { data, error } = await supabaseServer
    .from("tasks")
    .select("id, name, due_date")
    .like("name", `${COMMISSION_TASK_PREFIX}%`)
    .neq("status", "done")
    .order("due_date", { ascending: true })
    .order("id", { ascending: true })
    .limit(6);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((t) => ({
    taskId: String(t.id),
    period: commissionPeriodFromTask(String(t.name ?? "")),
    dueDate: t.due_date ? String(t.due_date).slice(0, 10) : null,
  }));
}

/** Mark a commission reminder paid. Only ever touches commission tasks. */
export async function markCommissionPaid(taskId: string): Promise<boolean> {
  const { data, error } = await supabaseServer
    .from("tasks")
    .update({ status: "done", completed: true })
    .eq("id", taskId)
    .like("name", `${COMMISSION_TASK_PREFIX}%`)
    .select("id");
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}

export async function getDashboardAccounting(
  safe: <T>(label: string, fallback: T, fn: () => Promise<T>) => Promise<T>,
  payments: boolean,
): Promise<DashboardAccounting> {
  const today = centralToday();
  const [amazon, commissions, faire] = await Promise.all([
    payments ? safe("Amazon payouts", [] as AccountingAmazonItem[], () => loadAmazon(today)) : [],
    safe("commissions", [] as AccountingCommissionItem[], () => loadCommissions(today)),
    safe("Faire payouts", null as AccountingFaire | null, () => loadFaire(today)),
  ]);
  return { amazon, commissions, faire, payments };
}
