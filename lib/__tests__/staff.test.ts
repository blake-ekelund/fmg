import { describe, expect, it } from "vitest";
import { isStaffProfile } from "@/lib/staff";

describe("who counts as staff", () => {
  it("needs a staff role and a name", () => {
    expect(isStaffProfile({ access: "owner", first_name: "Julie" })).toBe(true);
    expect(isStaffProfile({ access: "user", first_name: "Kari" })).toBe(true);
  });
  it("a store sign-up has the role but no name, and isn't staff", () => {
    expect(isStaffProfile({ access: "user", first_name: null })).toBe(false);
    expect(isStaffProfile({ access: "user", first_name: "  " })).toBe(false);
  });
  it("reps, unknown roles and missing profiles aren't staff", () => {
    expect(isStaffProfile({ access: "rep", first_name: "Kim" })).toBe(false);
    expect(isStaffProfile({ access: "superuser", first_name: "X" })).toBe(false);
    expect(isStaffProfile({ access: null, first_name: "X" })).toBe(false);
    expect(isStaffProfile(null)).toBe(false);
  });
});
