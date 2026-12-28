import { describe, expect, it } from "vitest";
import { authRouteDecision } from "../authRoutes";
import { securityStep, type PasswordStanding } from "../../components/auth/SecurityForms";

const enrolled: PasswordStanding = {
  ready: true, enforced: true, hasFactor: true, passed: true, mustChange: false,
  changedAt: "2026-12-28T12:00:00Z", daysLeft: 365, maxAgeDays: 365, expired: false,
};

describe("FMG sign-in navigation", () => {
  it.each([
    ["setup", { hasFactor: false, passed: false, mustChange: true }],
    ["code", { passed: false }],
    ["password", { mustChange: true }],
    ["error", { ready: false }],
  ] as const)("keeps a signed-in session at /auth/secure during %s", (step, changes) => {
    const state = { ...enrolled, ...changes };
    expect(authRouteDecision("/dashboard", true)).toBe("render");
    expect(securityStep(state)).toBe(step);
    // The shell redirects here. A second redirect to home would restart the loop.
    expect(authRouteDecision("/auth/secure", true)).toBe("render");
    expect(authRouteDecision("/auth/secure/", true)).toBe("render");
  });

  it("lets the security page finish and release a verified session", () => {
    expect(authRouteDecision("/auth/secure", true)).toBe("render");
    expect(securityStep(enrolled)).toBe("done");
    expect(authRouteDecision("/dashboard", true)).toBe("render");
  });

  it("requires sign-in to start setup or open an internal page", () => {
    expect(authRouteDecision("/auth/secure", false)).toBe("sign-in");
    expect(authRouteDecision("/dashboard", false)).toBe("sign-in");
    expect(authRouteDecision("/auth/sign-in", false)).toBe("render");
    expect(authRouteDecision("/auth/sign-in", true)).toBe("home");
  });

  it("keeps recovery links open before and after exchanging the email token", () => {
    for (const session of [true, false]) {
      expect(authRouteDecision("/auth/reset-password", session)).toBe("render");
      expect(authRouteDecision("/quarterly-check-in/form", session)).toBe("render");
    }
  });
});
