import { supabaseBrowser } from "@/lib/supabase/browser";
import type { KeyDateView, OccurrenceState } from "@/lib/keyDates";
import { dayText, daysUntil } from "@/lib/keyDates";

export type KeyDatesPayload = { ready: boolean; today: string; canEdit: boolean; items: KeyDateView[] };

async function call(method: string, body?: unknown, query = ""): Promise<KeyDatesPayload> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch(`/api/key-dates${query}`, {
    method,
    cache: "no-store",
    headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.error ?? `Couldn't reach Key Dates (${res.status}). Try again.`);
  return json as KeyDatesPayload;
}

export const fetchKeyDates = () => call("GET");
export const saveKeyDate = (id: string | null, fields: Record<string, unknown>) =>
  id ? call("PATCH", { id, ...fields }) : call("POST", fields);
export const deleteKeyDate = (id: string) => call("DELETE", undefined, `?id=${id}`);
export const setKeyDateDone = (id: string, year: number, done: boolean) => call("PATCH", { id, year, action: done ? "done" : "reopen" });
export const setKeyDateDay = (id: string, year: number, date: string | null) => call("PATCH", { id, year, action: "date", date });

export const STATE_CHIP: Record<OccurrenceState, string> = {
  done: "bg-emerald-50 text-emerald-700",
  overdue: "bg-red-50 text-red-700",
  due_soon: "bg-amber-50 text-amber-800",
  in_progress: "bg-blue-50 text-blue-700",
  upcoming: "bg-gray-100 text-gray-600",
};

/** "Due tomorrow", "Start in 12 days", … */
export function stateText(k: KeyDateView, today: string): string {
  const o = k.current;
  if (!o || !k.state) return "Done";
  const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);
  if (k.kind === "event") return daysUntil(today, o.day) > 60 ? dayText(o.day, today) : daysUntil(today, o.day) >= 0 ? `Is ${inDays(daysUntil(today, o.day))}` : "Passed";
  const left = daysUntil(today, o.due);
  if (left < 0) return `${-left} day${left === -1 ? "" : "s"} late`;
  if (o.start > today) {
    const n = daysUntil(today, o.start);
    return n > 60 ? `Starts ${dayText(o.start, today)}` : `Start ${inDays(n)}`;
  }
  return `Due ${inDays(left)}`;
}
