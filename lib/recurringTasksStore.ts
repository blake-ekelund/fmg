import { supabaseServer } from "@/lib/supabaseServer";
import { insertTaskAs } from "@/lib/taskInsert";
import { dueDateFor, fillName, namesEachOccurrence, occurrenceToRun, parseSteps, stepTasks, type RecurringRule } from "@/lib/recurringTasks";

/**
 * The daily job for repeating tasks (table recurring_tasks, rules in
 * lib/recurringTasks.ts). For every rule that is switched on it adds the task
 * for the latest day the rule landed on, once. A day the job missed is caught
 * up on its next run. A rule made of steps (column steps) adds one task per
 * step, each with its own owner and due day.
 */

export type StoredRule = RecurringRule & {
  id: string;
  name: string;
  description: string | null;
  owner: string | null;
  priority: string;
  active: boolean;
  starts_on: string;
  last_run_on: string | null;
  created_by: string | null;
  /** Set when the rule is made of steps (lib/recurringTasks.ts RuleStep). */
  steps?: unknown;
};

export const RULE_COLUMNS =
  "id, name, description, owner, priority, frequency, weekday, day_rule, month, due_days, due_day, active, starts_on, last_run_on, created_by";

const MISSING = /recurring_tasks|recurring_task_id|schema cache|does not exist/i;

export async function runRecurringTasks(today: string): Promise<{ ready: boolean; created: string[]; skipped: string[] }> {
  let { data, error } = await supabaseServer.from("recurring_tasks").select(RULE_COLUMNS + ", steps").eq("active", true);
  // Before the steps column exists, rules still run as single tasks.
  if (error && /steps/i.test(error.message)) {
    ({ data, error } = (await supabaseServer.from("recurring_tasks").select(RULE_COLUMNS).eq("active", true)) as never);
  }
  if (error) {
    if (MISSING.test(error.message)) return { ready: false, created: [], skipped: [] };
    throw new Error(error.message);
  }
  const created: string[] = [];
  const skipped: string[] = [];

  for (const rule of (data ?? []) as unknown as StoredRule[]) {
    const occurrence = occurrenceToRun(rule, today);
    if (!occurrence) continue;

    // Claim the day first, so two runs at once can't both add the task.
    let claim = supabaseServer.from("recurring_tasks").update({ last_run_on: occurrence }).eq("id", rule.id);
    claim = rule.last_run_on ? claim.eq("last_run_on", rule.last_run_on) : claim.is("last_run_on", null);
    const { data: claimed, error: claimErr } = await claim.select("id");
    if (claimErr) throw new Error(claimErr.message);
    if (!claimed?.length) continue;

    const giveBack = () => supabaseServer.from("recurring_tasks").update({ last_run_on: rule.last_run_on }).eq("id", rule.id);

    const steps = parseSteps(rule.steps);
    if (steps.length) {
      for (const t of stepTasks(rule.name, rule.description, steps, occurrence)) {
        // Never a second copy of a step: a re-run after a failure, the
        // dashboard's own commission reminder, or one added by hand.
        let dupe = supabaseServer.from("tasks").select("id").eq("name", t.name);
        // A name with its month in it is one of a kind; any other is told apart by its due day.
        if (!namesEachOccurrence(steps[t.step - 1].name)) dupe = dupe.eq("due_date", t.due_date);
        const { data: same } = await dupe.limit(1);
        if (same?.length) {
          skipped.push(t.name);
          continue;
        }
        const made = await insertTaskAs(rule.created_by, {
          name: t.name,
          description: t.description,
          owner: t.owner,
          priority: rule.priority,
          status: "todo",
          due_date: t.due_date,
          completed: false,
          notes: null,
          recurring_task_id: rule.id,
        });
        if (made.error) {
          await giveBack();
          throw new Error(`Couldn't add "${t.name}": ${made.error}`);
        }
        created.push(t.name);
      }
      continue;
    }

    const name = fillName(rule.name, occurrence);
    // A task named for its month may already be there (the dashboard adds the
    // commission reminder itself, and someone may have added one by hand).
    if (namesEachOccurrence(rule.name)) {
      const { data: same } = await supabaseServer.from("tasks").select("id").eq("name", name).limit(1);
      if (same?.length) {
        skipped.push(name);
        continue;
      }
    }

    const made = await insertTaskAs(rule.created_by, {
      name,
      description: rule.description ? fillName(rule.description, occurrence) : null,
      owner: rule.owner,
      priority: rule.priority,
      status: "todo",
      due_date: dueDateFor(rule, occurrence),
      completed: false,
      notes: null,
      recurring_task_id: rule.id,
    });
    if (made.error) {
      // Give the day back so the next run tries again.
      await giveBack();
      throw new Error(`Couldn't add "${name}": ${made.error}`);
    }
    created.push(name);
  }
  return { ready: true, created, skipped };
}
