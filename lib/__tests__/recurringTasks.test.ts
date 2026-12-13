import { describe, expect, it } from "vitest";
import {
  describeDue,
  describeRule,
  dueDateFor,
  fillName,
  latestOccurrence,
  nextOccurrence,
  occurrenceToRun,
  type RecurringRule,
} from "@/lib/recurringTasks";

const rule = (r: Partial<RecurringRule>): RecurringRule => ({
  frequency: "monthly",
  weekday: null,
  day_rule: "first_business",
  month: null,
  due_days: 0,
  due_day: null,
  ...r,
});

describe("first business day of the month", () => {
  const r = rule({});
  it("is the 1st when that is a weekday", () => {
    expect(latestOccurrence(r, "2026-12-13")).toBe("2026-12-01"); // Tuesday
  });
  it("moves to Monday when the 1st is a weekend", () => {
    expect(latestOccurrence(r, "2026-08-20")).toBe("2026-08-03"); // Aug 1 2026 is a Saturday
    expect(nextOccurrence(r, "2026-12-13")).toBe("2027-01-04"); // the 1st is New Year's Day
    expect(nextOccurrence(r, "2027-04-30")).toBe("2027-05-03"); // May 1 2027 is a Saturday
  });
  it("falls back to last month before this month's day arrives", () => {
    expect(latestOccurrence(r, "2026-08-02")).toBe("2026-07-01");
  });
});

describe("other day rules", () => {
  it("last business day", () => {
    expect(latestOccurrence(rule({ day_rule: "last_business" }), "2026-11-05")).toBe("2026-10-30"); // Oct 31 is a Saturday
  });
  it("a numbered day", () => {
    expect(nextOccurrence(rule({ day_rule: "15" }), "2026-12-15")).toBe("2027-01-15");
    expect(latestOccurrence(rule({ day_rule: "15" }), "2026-12-15")).toBe("2026-12-15");
  });
  it("weekly", () => {
    const r = rule({ frequency: "weekly", weekday: 1 });
    expect(latestOccurrence(r, "2026-12-13")).toBe("2026-12-07"); // Sunday → the Monday before
    expect(latestOccurrence(r, "2026-12-14")).toBe("2026-12-14");
    expect(nextOccurrence(r, "2026-12-14")).toBe("2026-12-21");
  });
  it("quarterly and yearly", () => {
    expect(nextOccurrence(rule({ frequency: "quarterly" }), "2026-12-13")).toBe("2027-01-04");
    expect(latestOccurrence(rule({ frequency: "quarterly" }), "2026-12-13")).toBe("2026-10-01");
    expect(nextOccurrence(rule({ frequency: "yearly", month: 3, day_rule: "10" }), "2026-12-13")).toBe("2027-03-10");
  });
});

describe("due date", () => {
  it("same day or days later", () => {
    expect(dueDateFor(rule({}), "2026-12-01")).toBe("2026-12-01");
    expect(dueDateFor(rule({ due_days: 3 }), "2026-12-30")).toBe("2027-01-02");
  });
  it("a day of the month, moved back off a weekend", () => {
    expect(dueDateFor(rule({ due_day: 15 }), "2026-12-01")).toBe("2026-12-15");
    expect(dueDateFor(rule({ due_day: 15 }), "2026-08-03")).toBe("2026-08-14"); // Aug 15 2026 is a Saturday
  });
});

describe("names and wording", () => {
  it("fills in the month", () => {
    expect(fillName("Pay commissions for {last_month}", "2027-01-01")).toBe("Pay commissions for December 2026");
    expect(fillName("Upload the A/R report for {month}", "2026-12-01")).toBe("Upload the A/R report for December 2026");
  });
  it("describes a rule", () => {
    expect(describeRule(rule({}))).toBe("Every month on the first business day");
    expect(describeRule(rule({ frequency: "weekly", weekday: 5 }))).toBe("Every Friday");
    expect(describeDue(rule({ due_day: 15 }))).toBe("due by the 15th");
  });
});

describe("what the daily job does", () => {
  const r = { ...rule({}), starts_on: "2026-12-13", last_run_on: null as string | null };
  it("does nothing for a day before the rule started", () => {
    expect(occurrenceToRun(r, "2026-12-20")).toBeNull();
  });
  it("adds the task on the day", () => {
    // New Year's Day is a holiday, so nothing on the 1st; the task comes on Monday the 4th.
    expect(occurrenceToRun(r, "2027-01-01")).toBeNull();
    expect(occurrenceToRun(r, "2027-01-04")).toBe("2027-01-04");
  });
  it("catches up after a missed day, once", () => {
    expect(occurrenceToRun(r, "2027-01-06")).toBe("2027-01-04");
    expect(occurrenceToRun({ ...r, last_run_on: "2027-01-04" }, "2027-01-06")).toBeNull();
  });
});

import { businessDayOfMonth, describeStepDue, parseSteps, stepDueDate, stepTasks } from "@/lib/recurringTasks";
import { filterIconFor } from "@/components/ui/filterIcon";

describe("a repeating task made of steps", () => {
  const steps = parseSteps([
    { name: "Upload the A/R report for {month}", owner: "Julie", due: "bd:1" },
    { name: "Build the commission report for {last_month}", owner: "Blake", due: "bd:3" },
    { name: "Pay commissions for {last_month}", owner: "Julie", due: "bd:5" },
    { name: "Enter {last_month} commissions in QuickBooks", owner: "Julie", due: "eom" },
    { name: "  ", owner: "Nobody", due: "bd:2" },
  ]);

  it("drops steps with no name and keeps the rest in order", () => {
    expect(steps.map((s) => s.owner)).toEqual(["Julie", "Blake", "Julie", "Julie"]);
  });

  it("counts business days past weekends and holidays", () => {
    // January 2027: the 1st is New Year's Day (Friday), so day 1 is Monday the 4th.
    expect(businessDayOfMonth(2027, 1, 1)).toBe("2027-01-04");
    expect(businessDayOfMonth(2027, 1, 3)).toBe("2027-01-06");
    expect(businessDayOfMonth(2027, 1, 5)).toBe("2027-01-08");
  });

  it("gives each step its own task, person and due day", () => {
    const tasks = stepTasks("Commissions for {last_month}", null, steps, "2027-01-04");
    expect(tasks.map((t) => [t.name, t.owner, t.due_date])).toEqual([
      ["Upload the A/R report for January 2027", "Julie", "2027-01-04"],
      ["Build the commission report for December 2026", "Blake", "2027-01-06"],
      ["Pay commissions for December 2026", "Julie", "2027-01-08"],
      ["Enter December 2026 commissions in QuickBooks", "Julie", "2027-01-29"],
    ]);
    expect(tasks[1].description).toContain("Step 2 of 4: Commissions for December 2026.");
    expect(tasks[1].description).toContain("Comes after step 1: Upload the A/R report for January 2027 (Julie, due Jan 4).");
    expect(tasks[1].description).toContain("Next is step 3: Pay commissions for December 2026 (Julie, due Jan 8).");
  });

  it("reads the other due rules", () => {
    expect(stepDueDate("day:15", "2027-05-03")).toBe("2027-05-14"); // the 15th is a Saturday
    expect(stepDueDate("plus:2", "2027-05-03")).toBe("2027-05-05");
    expect(stepDueDate("bd:1", "2027-05-10")).toBe("2027-05-10"); // never before the tasks appear
    expect(describeStepDue("bd:3")).toBe("by business day 3");
    expect(describeStepDue("eom")).toBe("by the end of the month");
    expect(parseSteps([{ name: "x", due: "nonsense" }])[0].due).toBe("plus:0");
  });
});

describe("the icon a filter picks from its words", () => {
  const name = (w: string) => filterIconFor(w).Icon.displayName;
  it("matches whole words, not parts of other words", () => {
    expect(name("All statuses")).toBe(name("Any status"));
    expect(name("All states states")).not.toBe(name("All statuses"));
    expect(name("Deliverability")).not.toBe(name("Live")); // "deliver" holds "live"
    expect(name("Wholesale")).not.toBe(name("Who asked"));
    expect(name("Any email status")).not.toBe(name("All statuses"));
  });
});
