import { describe, expect, it } from "vitest";
import { groupActivity, groupBreakdown, groupHeadline, groupNames, groupTook, plural, type ActivityGroup } from "@/lib/activityGroups";
import type { ActivityRow } from "@/lib/activityLabels";

let nextId = 1000;
/** A row `sec` seconds after 10:00:00; ids rise with time like the real log. */
const row = (sec: number, more: Partial<ActivityRow> = {}): ActivityRow => ({
  id: nextId++,
  at: new Date(Date.UTC(2026, 11, 12, 10, 0, sec)).toISOString(),
  actor_id: "blake",
  actor_name: "Blake",
  via: "server",
  table_name: "storefront_discount_codes",
  record_id: null,
  label: null,
  action: "insert",
  before: null,
  after: {},
  ...more,
});
/** The log is read newest first. */
const log = (rows: ActivityRow[]) => [...rows].sort((a, b) => b.id - a.id);
const groups = (rows: ActivityRow[]) => groupActivity(log(rows)).filter((e): e is ActivityGroup => e.kind === "group");

describe("groupActivity", () => {
  it("puts a run of the same thing by one person on one line", () => {
    const rows = Array.from({ length: 40 }, (_, i) => row(i * 0.2, { label: `MISSYOU20-${i}` }));
    const out = groupActivity(log(rows));
    expect(out).toHaveLength(1);
    const g = out[0] as ActivityGroup;
    expect(g.rows).toHaveLength(40);
    expect(g.rows[0].id).toBeGreaterThan(g.rows[39].id);
    expect(groupNames(g)).toBe("MISSYOU20-0, MISSYOU20-1, MISSYOU20-2 and 37 more");
  });

  it("leaves one or two changes as separate lines", () => {
    const out = groupActivity(log([row(0), row(1)]));
    expect(out.map((e) => e.kind)).toEqual(["row", "row"]);
  });

  it("starts a new go after a pause, and keeps a slow steady run together", () => {
    // Ten seconds apart each: one go, though it lasts 40 seconds.
    expect(groups([0, 10, 20, 30, 40].map((s) => row(s)))).toHaveLength(1);
    // Two bursts a minute apart: two goes.
    const two = groups([0, 1, 2, 60, 61, 62].map((s) => row(s)));
    expect(two.map((g) => g.rows.length)).toEqual([3, 3]);
  });

  it("keeps people and kinds of change apart", () => {
    const out = groupActivity(
      log([
        row(0),
        row(1, { actor_id: "julie", actor_name: "Julie" }),
        row(2),
        row(3, { action: "update" }),
        row(4),
      ]),
    );
    // Blake's three adds are one line even with Julie's add and his edit in between.
    expect(out.map((e) => (e.kind === "group" ? e.rows.length : e.row.actor_id + e.row.action))).toEqual([3, "blakeupdate", "julieinsert"]);
  });

  it("joins the records an automation is made of", () => {
    const [g] = groups([
      row(0, { table_name: "automations", label: "Sassy drip" }),
      row(1, { table_name: "email_templates" }),
      row(1, { table_name: "automation_steps" }),
      row(2, { table_name: "email_templates" }),
      row(2, { table_name: "automation_steps" }),
    ]);
    expect(g.rows).toHaveLength(5);
    expect(groupHeadline(g)).toBe("Added 5 records");
    expect(groupBreakdown(g)).toContain("2 email templates");
    expect(groupTook(g)).toBe("in 2 seconds");
  });

  it("keeps the log's order", () => {
    const old = row(0, { action: "delete" });
    const run = [row(100), row(101), row(102)];
    const newer = row(200, { action: "update" });
    const out = groupActivity(log([old, ...run, newer]));
    expect(out.map((e) => (e.kind === "group" ? "group" : e.row.action))).toEqual(["update", "group", "delete"]);
  });
});

describe("words", () => {
  it("counts in plain words", () => {
    const [g] = groups([row(0), row(0), row(0)]);
    expect(groupHeadline(g)).toBe("Added 3 discount codes");
    expect(groupTook(g)).toBe("");
    expect(plural("blog post")).toBe("blog posts");
    expect(plural("customer's agency")).toBe("customer's agencies");
    expect(plural("email settings")).toBe("email settings");
    expect(plural("address")).toBe("addresses");
  });
});
