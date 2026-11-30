import { describe, expect, it } from "vitest";
import { isDay, minusMonths, occurrence, openWork, reminderMarks, viewOf, type KeyDateRule, type KeyDateRun } from "@/lib/keyDates";

const rule = (p: Partial<KeyDateRule>): KeyDateRule => ({
  id: "k", name: "K", section: "Other", kind: "deadline", month: 12, day: 1, holiday: null, tentative: false, repeats: true,
  first_year: 2026, ready_days: 0, lead_amount: 0, lead_unit: "days", owner: null, checklist: [], notes: null, sort: 0, ...p,
});
const run = (p: Partial<KeyDateRun>): KeyDateRun => ({
  key_date_id: "k", year: 2026, date_override: null, task_id: null, done_at: null, done_by: null, reminded: [], ...p,
});

describe("key dates", () => {
  it("works back from the deadline", () => {
    expect(occurrence(rule({ lead_amount: 60 }), 2026)).toMatchObject({ start: "2026-10-02", due: "2026-12-01" });
    expect(occurrence(rule({ lead_amount: 6, lead_unit: "months" }), 2027).start).toBe("2027-06-01");
    expect(occurrence(rule({ month: 5, lead_amount: 30 }), 2027).start).toBe("2027-04-01");
    expect(occurrence(rule({ month: 6, lead_amount: 3, lead_unit: "months" }), 2027).start).toBe("2027-03-01");
    expect(minusMonths("2027-05-31", 3)).toBe("2027-02-28");
  });
  it("campaigns: moving holidays, ready before the day, across a year end", () => {
    const c = { ready_days: 21, lead_amount: 5, lead_unit: "weeks" as const };
    expect(occurrence(rule({ ...c, holiday: "mothers-day" }), 2027)).toMatchObject({ day: "2027-05-09", due: "2027-04-18", start: "2027-03-14" });
    expect(occurrence(rule({ ...c, holiday: "new-year" }), 2027)).toMatchObject({ due: "2026-12-11", start: "2026-11-06" });
    expect(occurrence(rule({ ...c, holiday: "valentines" }), 2027).start).toBe("2026-12-20");
  });
  it("stays late until done, then moves to next year", () => {
    const k = rule({ lead_amount: 60 });
    expect(viewOf(k, [], "2026-11-30")).toMatchObject({ state: "due_soon", current: { year: 2026 }, next: { year: 2027 } });
    expect(viewOf(k, [], "2027-03-01")).toMatchObject({ state: "overdue", current: { year: 2026 } });
    expect(viewOf(k, [run({ done_at: "x" })], "2027-03-01")).toMatchObject({ state: "upcoming", current: { year: 2027 }, lastDone: { year: 2026 } });
    expect(viewOf(rule({ repeats: false }), [run({ done_at: "x" })], "2027-03-01")).toMatchObject({ current: null, state: null });
  });
  it("events pass on their own and take a year's real date", () => {
    const k = rule({ kind: "event", month: 1, tentative: true, first_year: 2027 });
    expect(viewOf(k, [], "2027-01-02").current?.year).toBe(2028);
    const o = viewOf(k, [run({ year: 2027, date_override: "2027-01-12" })], "2027-01-02").current;
    expect(o).toMatchObject({ day: "2027-01-12", tentative: false });
    expect(openWork(k, [], "2027-01-02")).toEqual([]);
  });
  it("reminds at each mark", () => {
    const o = occurrence(rule({ lead_amount: 60 }), 2026);
    expect(reminderMarks(o, "2026-10-01")).toEqual([]);
    expect(reminderMarks(o, "2026-10-02")).toEqual(["start"]);
    expect(reminderMarks(o, "2026-11-30")).toEqual(["start", "30", "14", "7", "3", "1"]);
    expect(reminderMarks(o, "2026-12-02")).toContain("late:2026-12-02");
  });
  it("rejects dates that don't exist", () => {
    expect([isDay("2027-02-30"), isDay("2027-02-28"), isDay("x")]).toEqual([false, true, false]);
  });
});
