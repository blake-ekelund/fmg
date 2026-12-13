import { describe, expect, it } from "vitest";
import { isBusinessDay, usHolidayName, usHolidays } from "@/lib/usHolidays";
import { dayInMonth, dueDateFor, nextOccurrence, type RecurringRule } from "@/lib/recurringTasks";
import { commissionCycleFor } from "@/lib/commissionReminder";

describe("usHolidays", () => {
  it("knows 2027's days off", () => {
    expect([...usHolidays(2027).keys()].sort()).toEqual([
      "2027-01-01", // New Year's Day (Friday)
      "2027-01-18", // MLK
      "2027-02-15", // Presidents' Day
      "2027-05-31", // Memorial Day
      "2027-06-18", // Juneteenth, a Saturday, observed Friday
      "2027-07-05", // July 4, a Sunday, observed Monday
      "2027-09-06", // Labor Day
      "2027-10-11", // Columbus Day
      "2027-11-11", // Veterans Day
      "2027-11-25", // Thanksgiving
      "2027-12-24", // Christmas, a Saturday, observed Friday
      "2027-12-31", // New Year's Day 2028, a Saturday, observed Friday
    ]);
    expect(usHolidayName("2027-11-25")).toBe("Thanksgiving");
    expect(usHolidayName("2027-11-26")).toBeNull();
  });

  it("treats weekends and holidays as days off", () => {
    expect(isBusinessDay(2027, 1, 1)).toBe(false);
    expect(isBusinessDay(2027, 1, 2)).toBe(false); // Saturday
    expect(isBusinessDay(2027, 1, 4)).toBe(true);
  });
});

describe("business-day rules skip holidays", () => {
  const monthly: RecurringRule = { frequency: "monthly", weekday: null, day_rule: "first_business", month: null, due_days: 0, due_day: null };

  it("moves the first business day past New Year's Day", () => {
    expect(dayInMonth("first_business", 2027, 1)).toBe("2027-01-04");
    expect(nextOccurrence(monthly, "2026-12-13")).toBe("2027-01-04");
    // A month that starts on an ordinary weekday is unchanged.
    expect(dayInMonth("first_business", 2027, 2)).toBe("2027-02-01");
    // Labor Day: September 1, 2025 was a Monday holiday.
    expect(dayInMonth("first_business", 2025, 9)).toBe("2025-09-02");
  });

  it("moves the last business day back off a holiday", () => {
    // December 31, 2027 is the observed New Year's Day.
    expect(dayInMonth("last_business", 2027, 12)).toBe("2027-12-30");
    // Memorial Day is the last Monday of May.
    expect(dayInMonth("last_business", 2027, 5)).toBe("2027-05-28");
  });

  it("moves a due day back off a holiday", () => {
    // Due by the 11th in November 2027 (Veterans Day, a Thursday).
    expect(dueDateFor({ ...monthly, due_day: 11 }, "2027-11-01")).toBe("2027-11-10");
  });

  it("starts the commission reminder on the same day", () => {
    const c = commissionCycleFor("2027-01-10");
    expect(c.startsOn).toBe("2027-01-04");
    expect(c.dueDate).toBe("2027-01-15");
    expect(c.taskName).toBe("Pay commissions for December 2026");
  });
});
