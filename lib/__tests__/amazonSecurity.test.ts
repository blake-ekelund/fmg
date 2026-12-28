import { describe, it, expect } from "vitest";
import {
  actionRecord,
  blankPlan,
  blankControls,
  monthsAfter,
  notificationDue,
  staffPlan,
  PLAN,
  type Entry,
} from "../amazonSecurity";

const valid = {
  ...blankPlan,
  phone: "2125550001",
  email: "lead@example.com",
  backup: "Duty manager",
  backupPhone: "2125550002",
  backupEmail: "backup@example.com",
  seller: "seller-id",
  evidence: "Restricted records",
  review: "Tested compromised credentials with the backup.",
};
const approved = { action: "approved", previous: null, fields: valid, confirmed: true };
const active: Entry = {
  ...actionRecord(approved, [], "owner", true),
  id: "v1",
  created_at: "2026-08-31T12:00:00Z",
};
describe("Amazon approval records", () => {
  it("allows incomplete drafts but never an incomplete approval", () => {
    const draft = actionRecord({ action: "draft", fields: blankPlan, previous: null }, [], "owner", true);
    expect(draft.kind).toBe("draft");
    expect(() => actionRecord({ ...approved, fields: blankPlan }, [], "owner", true)).toThrow();
    expect(() => actionRecord({ ...approved, confirmed: false }, [], "owner", true)).toThrow();
    expect(() =>
      actionRecord({ ...approved, fields: { ...valid, backup: valid.lead } }, [], "owner", true),
    ).toThrow();
    expect(() =>
      actionRecord({ ...approved, fields: { ...valid, backupPhone: valid.phone } }, [], "owner", true),
    ).toThrow();
  });
  it("attributes immutable plan text and approval to the session", () => {
    expect(
      actionRecord({ ...approved, actor_id: "forged", text: ["replacement"] }, [], "owner", true),
    ).toMatchObject({ actor_id: "owner", payload: { text: PLAN, contacts: valid } });
    expect(() => actionRecord(approved, [active], "owner", true)).toThrow(/changed/);
  });
  it("withholds drafts, identifiers, records locations and review notes from staff", () => {
    expect(staffPlan({ ...active, kind: "draft" })).toBeNull();
    const view = staffPlan(active)!;
    expect(view.due).toBe("2027-02-28T12:00:00.000Z");
    expect(view.contacts).toEqual({
      lead: valid.lead,
      email: valid.email,
      phone: valid.phone,
      backup: valid.backup,
      backupPhone: valid.backupPhone,
      backupEmail: valid.backupEmail,
    });
    expect(JSON.stringify(view)).not.toContain(valid.review);
  });
  it("only accepts staff acknowledgments against the current approval", () => {
    expect(actionRecord({ action: "ack", previous: "v1" }, [active], "staff", false)).toMatchObject({
      actor_id: "staff",
      kind: "ack",
      previous_id: "v1",
    });
    expect(() => actionRecord({ action: "ack", previous: "v0" }, [active], "staff", false)).toThrow();
    for (const action of ["approved", "controls", "draft", "incident", "notified"])
      expect(() => actionRecord({ ...approved, action }, [], "staff", false)).toThrow(/owners/);
  });
  it("computes absolute 24-hour deadlines over a daylight-saving time change", () => {
    expect(notificationDue("2026-03-08T01:30:00-05:00")).toBe("2026-03-09T06:30:00.000Z");
    expect(monthsAfter("2024-02-29", 12)).toBe("2025-02-28T00:00:00.000Z");
  });
  it("requires real detection and notice records with a consistent timeline", () => {
    const when = Date.parse("2026-12-28T12:00:00Z");
    const event = { action: "incident", reference: "INC-1", time: "2026-12-27T03:00:00Z" };
    const record = { ...actionRecord(event, [], "owner", true, when), created_at: "today", id: "id1" };
    expect(() => actionRecord({ ...event, time: "2026-12-30" }, [], "owner", true, when)).toThrow();
    const notice = {
      action: "notified",
      previous: "id1",
      time: "2026-12-27T04:00:00Z",
      reference: "mail-1",
      confirmed: true,
    };
    expect(actionRecord(notice, [record], "owner", true, when).kind).toBe("notified");
    expect(() => actionRecord({ ...notice, confirmed: false }, [record], "owner", true, when)).toThrow();
    expect(() => actionRecord({ ...notice, time: "2026-12-26" }, [record], "owner", true, when)).toThrow();
    expect(() => actionRecord(notice, [], "owner", true, when)).toThrow();
  });
  it("rejects malformed and future rotation dates", () => {
    for (const rotation of ["bad", "2026-02-31", "2999-01-01"])
      expect(() =>
        actionRecord(
          { action: "controls", fields: { ...blankControls, rotation }, previous: null },
          [],
          "owner",
          true,
        ),
      ).toThrow();
  });
});
