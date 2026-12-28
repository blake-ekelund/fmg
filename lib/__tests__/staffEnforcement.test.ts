import { beforeEach, describe, it, expect, vi } from "vitest";
import { securityStep, type PasswordStanding } from "../../components/auth/SecurityForms";
import { currentStaffPassword, staffSessionReady, passwordStatus, changePassword } from "../staffSecurity";
import { GET, POST } from "../../app/api/auth/amazon-security/route";

const mocks = vi.hoisted(() => ({
  read: vi.fn(),
  auth: vi.fn(),
  save: vi.fn(),
  overview: vi.fn(),
  update: vi.fn(),
}));
vi.mock("../supabaseServer", () => ({
  supabaseServer: {
    auth: { admin: { updateUserById: mocks.update } },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.read }) }) }),
  },
}));
vi.mock("../email/server-auth", () => ({ requireInternalUser: mocks.auth }));
vi.mock("../amazonSecurityStore", () => ({
  securityOverview: mocks.overview,
  addSecurityRecord: mocks.save,
  InvalidRecord: class extends Error {},
}));
const current = { changed_at: new Date().toISOString(), requires_reset: false };
const ready = {
  ready: true,
  enforced: true,
  hasFactor: true,
  passed: true,
  mustChange: false,
} as PasswordStanding;
const user = { id: "actor", aal: "aal2", verifiedFactor: true };
beforeEach(() => {
  vi.resetAllMocks();
  mocks.read.mockResolvedValue({ data: current, error: null });
});
describe("staff requirements", () => {
  it("requires enrollment, then verification, then renewal", () => {
    expect(securityStep({ ...ready, hasFactor: false, passed: false, mustChange: true })).toBe("setup");
    expect(securityStep({ ...ready, passed: false, mustChange: true })).toBe("code");
    expect(securityStep({ ...ready, mustChange: true })).toBe("password");
    expect(securityStep(ready)).toBe("done");
    expect(securityStep({ ...ready, ready: false })).toBe("error");
  });
  it("rejects expired, missing and invalidated credentials", () => {
    expect(currentStaffPassword(current)).toBe(true);
    for (const row of [
      null,
      { ...current, changed_at: "invalid" },
      { ...current, requires_reset: true },
      { ...current, changed_at: new Date(Date.now() - 365 * 86400000).toISOString() },
    ])
      expect(currentStaffPassword(row)).toBe(false);
  });
  it("rejects password-only and stale MFA sessions before data access", async () => {
    expect(await staffSessionReady({ ...user, aal: "aal1" })).toBe(false);
    expect(await staffSessionReady({ ...user, verifiedFactor: false })).toBe(false);
    expect(mocks.read).not.toHaveBeenCalled();
    expect(await staffSessionReady(user)).toBe(true);
    mocks.read.mockResolvedValue({ error: "offline" });
    expect(await staffSessionReady(user)).toBe(false);
    expect(await passwordStatus(user.id)).toMatchObject({ mustChange: true, ready: false });
  });
  it("requires first renewal but leaves external rep setup optional", async () => {
    mocks.read.mockResolvedValue({ data: null });
    expect((await passwordStatus(user.id)).mustChange).toBe(true);
    expect((await passwordStatus(user.id, false)).mustChange).toBe(false);
  });
  it("never replaces the password while the history store is offline", async () => {
    mocks.read
      .mockResolvedValueOnce({ data: { first_name: "Alice" } })
      .mockResolvedValueOnce({ error: "offline" });
    await expect(changePassword({ userId: "actor", password: "OnlyForTesting!342" })).rejects.toThrow(
      /history/,
    );
    expect(mocks.update).not.toHaveBeenCalled();
  });
});
describe("security API", () => {
  const req = (action: string) =>
    new Request("https://example.org", { method: "POST", body: JSON.stringify({ action }) });
  it("denies incomplete sign-ins and keeps approval owner-only", async () => {
    mocks.auth.mockResolvedValue(null);
    expect((await GET(req("draft"))).status).toBe(401);
    expect((await POST(req("ack"))).status).toBe(401);
    mocks.auth.mockResolvedValue({ id: "a", access: "admin" });
    expect((await POST(req("approved"))).status).toBe(403);
    expect(mocks.save).not.toHaveBeenCalled();
    expect((await POST(req("ack"))).status).toBe(200);
    mocks.auth.mockResolvedValue({ id: "b", access: "owner" });
    expect((await POST(req("approved"))).status).toBe(200);
    expect((await GET(req("draft"))).headers.get("cache-control")).toContain("no-store");
  });
});
