/**
 * Activity Log: changes made in one go shown as one line.
 *
 * Making 40 unique discount codes, or an automation with its steps and
 * emails, writes one row per record. Read one at a time they bury everything
 * else, so rows by the same person doing the same thing (adding, editing or
 * deleting) seconds apart are put together. Nothing is changed in the
 * database: this only decides how the page lists the rows. Pure.
 */

import { thingOf, type ActivityRow } from "@/lib/activityLabels";

/** Rows this close to the one before them belong to the same go. */
export const GROUP_GAP_SECONDS = 15;
/** Fewer than this stays as separate lines. */
export const GROUP_MIN = 3;

export type ActivityGroup = {
  kind: "group";
  /** Stable for the page: the id of its newest row. */
  key: string;
  /** Newest first, as the log lists them. */
  rows: ActivityRow[];
  action: ActivityRow["action"];
  /** How many of each kind of record, most first. */
  things: { table: string; count: number }[];
  /** First and last moment of the go. */
  from: string;
  to: string;
};
export type ActivityEntry = { kind: "row"; row: ActivityRow } | ActivityGroup;

const VERB: Record<ActivityRow["action"], string> = { insert: "Added", update: "Edited", delete: "Deleted" };

/** "discount code" → "discount codes", "automation enrollment" → "automation enrollments". */
export function plural(thing: string): string {
  if (/\b(copy|news|settings|details)$/i.test(thing)) return thing;
  if (/[^aeiou]y$/i.test(thing)) return thing.slice(0, -1) + "ies";
  if (/(s|x|ch|sh)$/i.test(thing)) return thing + "es";
  return thing + "s";
}

const counted = (table: string, n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? thingOf(table) : plural(thingOf(table))}`;

/** "Added 40 discount codes", or "Added 9 records" when the go touched several kinds. */
export function groupHeadline(g: ActivityGroup): string {
  if (g.things.length === 1) return `${VERB[g.action]} ${counted(g.things[0].table, g.things[0].count)}`;
  return `${VERB[g.action]} ${g.rows.length.toLocaleString("en-US")} records`;
}

/** For a go across several kinds: "1 automation, 4 automation steps, 4 email templates". */
export function groupBreakdown(g: ActivityGroup): string {
  return g.things.length > 1 ? g.things.map((t) => counted(t.table, t.count)).join(", ") : "";
}

/** The first few records by name, and how many more: "A, B, C and 37 more". */
export function groupNames(g: ActivityGroup, show = 3): string {
  // Oldest first, so the names read in the order they were made.
  const names = [...new Set([...g.rows].reverse().map((r) => (r.label || r.record_id || "").trim()).filter(Boolean))];
  if (!names.length) return "";
  const first = names.slice(0, show).join(", ");
  return names.length > show ? `${first} and ${(names.length - show).toLocaleString("en-US")} more` : first;
}

/** "in 12 seconds", "in 2 minutes", or "" when it was all at once. */
export function groupTook(g: ActivityGroup): string {
  const s = Math.round((Date.parse(g.to) - Date.parse(g.from)) / 1000);
  if (!Number.isFinite(s) || s < 1) return "";
  if (s < 90) return `in ${s} ${s === 1 ? "second" : "seconds"}`;
  return `in ${Math.round(s / 60)} minutes`;
}

/**
 * Put rows made in one go together. `rows` is newest first (how the log is
 * read) and the result keeps that order: a group sits where its newest row
 * was. Other people's changes in between don't break a go up.
 */
export function groupActivity(rows: ActivityRow[]): ActivityEntry[] {
  const runs: ActivityRow[][] = [];
  // The run each person + action is still adding to, with its oldest time so far.
  const openRun = new Map<string, { run: ActivityRow[]; oldest: number }>();
  for (const r of rows) {
    const key = `${r.actor_id}|${r.action}`;
    const at = Date.parse(r.at);
    const cur = openRun.get(key);
    if (cur && Number.isFinite(at) && cur.oldest - at <= GROUP_GAP_SECONDS * 1000 && cur.oldest - at >= -1000) {
      cur.run.push(r);
      cur.oldest = Math.min(cur.oldest, at);
      continue;
    }
    const run = [r];
    runs.push(run);
    openRun.set(key, { run, oldest: at });
  }

  // Short runs go back to separate lines; everything is then put in log order.
  const entries: { id: number; entry: ActivityEntry }[] = [];
  for (const run of runs) {
    if (run.length < GROUP_MIN) {
      for (const row of run) entries.push({ id: row.id, entry: { kind: "row", row } });
      continue;
    }
    const by = new Map<string, number>();
    for (const r of run) by.set(r.table_name, (by.get(r.table_name) ?? 0) + 1);
    entries.push({
      id: run[0].id,
      entry: {
        kind: "group",
        key: `g${run[0].id}`,
        rows: run,
        action: run[0].action,
        things: [...by.entries()].map(([table, count]) => ({ table, count })).sort((a, b) => b.count - a.count || a.table.localeCompare(b.table)),
        from: run[run.length - 1].at,
        to: run[0].at,
      },
    });
  }
  return entries.sort((a, b) => b.id - a.id).map((e) => e.entry);
}
