import { describe, it, expect } from "vitest";
import {
  actionRecord,
  blankPlan,
  blankControls,
  monthsAfter,
  notificationDue,
  staffPlan,
  planForEditor,
  PLAN,
  type Entry,
} from "../amazonSecurity";

const valid = {
  ...blankPlan,
  lead: "Incident lead",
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
  });
  it("requires only a named contact and monitored email with the owner's confirmation", () => {
    const contact = { lead: "Jamie Smith", email: "reports@example.com" };
    const approve = (fields: unknown) => actionRecord({ ...approved, fields }, [], "owner", true);
    const record = approve(contact);
    expect(record.payload.contacts).toEqual({ ...blankPlan, ...contact });
    expect(staffPlan({ ...active, ...record })?.contacts).toMatchObject({ ...contact, backup: "" });
    for (const fields of [
      null,
      [],
      {},
      { lead: contact.lead },
      { email: contact.email },
      { ...contact, lead: "  " },
      { ...contact, lead: "TBD" },
      { ...contact, email: "invalid" },
      { ...contact, backupEmail: "not-an-email" },
      { ...contact, email: true },
    ])
      expect(() => approve(fields)).toThrow();
    expect(approve({ ...contact, review: "OK" }).kind).toBe("approved");
    expect(
      actionRecord({ action: "draft", fields: { lead: contact.lead }, previous: null }, [], "owner", true)
        .payload.contacts,
    ).toEqual({ ...blankPlan, lead: contact.lead });
  });
  it("suggests the owner's contact only before the first save", () => {
    const owner = { name: "Jamie Smith", email: "jamie@example.com" };
    expect(planForEditor(undefined, owner)).toEqual({ ...blankPlan, lead: owner.name, email: owner.email });
    expect(planForEditor(undefined, { name: owner.email, email: owner.email }).lead).toBe("");
    expect(planForEditor(undefined)).toEqual(blankPlan);
    expect(planForEditor({ ...active, kind: "draft" }, owner)).toEqual(valid);
    expect(planForEditor(active, owner)).toEqual({ ...valid, review: "" });
  });
  it("keeps optional records when omitted without silently reapproving old contact details", () => {
    const update = (fields: object) =>
      actionRecord({ ...approved, previous: active.id, fields }, [active], "owner", true);
    const changes = { lead: "New lead", email: "new@example.com" };
    expect(update(changes).payload.contacts).toEqual({ ...valid, ...changes, review: "" });
    expect(update({ ...changes, phone: "" }).payload.contacts).toMatchObject({ phone: "" });
    expect(() => update({})).toThrow();
    const legacy = { ...active, payload: { contacts: valid, text: [["Previous plan", "As approved"]] } };
    expect(staffPlan(legacy)?.text).toEqual(legacy.payload.text);
    expect(planForEditor(legacy).review).toBe("");
    expect(legacy.payload.contacts.review).toBe(valid.review);
  });
  it("retains reporting, escalation and review even when no backup is listed", () => {
    const plan = PLAN.flat().join(" ");
    for (const required of [
      "security@amazon.com within 24 hours of detection",
      "owner or administrator",
      "every six months",
      "after major changes",
      "investigates",
      "evidence",
    ])
      expect(plan).toContain(required);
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
