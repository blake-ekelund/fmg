import { describe, expect, it } from "vitest";
import { nameParts, passwordDaysLeft, passwordProblems, passwordRules, passwordTooNew } from "../passwordPolicy";

const person = { firstName: "Julie", lastName: "Ekelund", email: "julie.e@example.com" };

describe("passwordProblems", () => {
  it("accepts a password that meets every rule", () => {
    expect(passwordProblems("Lavender-Field-42", person)).toEqual([]);
  });

  it("names each rule that is missed", () => {
    expect(passwordProblems("short", person)).toEqual(["Use at least 12 characters.", "Add an upper-case letter.", "Add a number.", "Add a special character, such as ! ? # $ or -."]);
    expect(passwordProblems("alllowercase-and-long1", person)).toEqual(["Add an upper-case letter."]);
    expect(passwordProblems("NoSpecialCharacter12", person)).toEqual(["Add a special character, such as ! ? # $ or -."]);
  });

  it("a space is not a special character", () => {
    expect(passwordRules("Twelve Chars Long 1", person).find((r) => r.key === "special")?.ok).toBe(false);
  });

  it("refuses any part of the person's name, whatever the case", () => {
    expect(passwordProblems("xxJULIExx-Field-42", person)).toEqual(["Leave your name out of it."]);
    expect(passwordProblems("Lavender-ekelund-42", person)).toEqual(["Leave your name out of it."]);
  });

  it("with nobody to compare against, only the password's own rules apply", () => {
    expect(passwordProblems("Julie-Ekelund-42!")).toEqual([]);
  });
});

describe("nameParts", () => {
  it("uses name parts and the email's own name, three letters or longer", () => {
    expect(nameParts({ firstName: "Mary Ann", lastName: "Li", email: "ma.li-smith99@example.com" })).toEqual(["mary", "ann", "smith"]);
  });
});

describe("dates", () => {
  const now = new Date("2026-12-06T12:00:00Z");
  it("counts the days left of 365", () => {
    expect(passwordDaysLeft("2026-12-06T12:00:00Z", now)).toBe(365);
    expect(passwordDaysLeft("2025-12-07T12:00:00Z", now)).toBe(1);
    expect(passwordDaysLeft("2025-12-06T12:00:00Z", now)).toBe(0);
    expect(passwordDaysLeft("2025-01-01T00:00:00Z", now)).toBeLessThan(0);
    expect(passwordDaysLeft(null, now)).toBeNull();
  });
  it("a password is too new to change for a day", () => {
    expect(passwordTooNew("2026-12-06T00:00:00Z", now)).toBe(true);
    expect(passwordTooNew("2026-12-05T11:59:00Z", now)).toBe(false);
    expect(passwordTooNew(null, now)).toBe(false);
  });
});
