import { describe, expect, it } from "vitest";
import { overlapsWith, planAutomation, sendDays } from "../sageBuild";

describe("planning an automation from Sage's answers", () => {
  it("builds a brand-scoped welcome series for shoppers that stops on an order", () => {
    const p = planAutomation({ brand: "sassy", audience: "d2c", starts: "first_order", daysAfter: 1, waits: [0, 4, 6] });
    expect(p.trigger_type).toBe("order_event");
    expect(p.trigger_config).toMatchObject({
      audience: "d2c",
      brand: "Sassy",
      order_event_type: "first",
      days_after: 1,
      lookback_days: 7,
      exit_on_order: true,
      flow_kind: "journey",
      priority: 5,
    });
    expect(p.delays).toEqual([0, 4, 6]);
    expect(sendDays(p.delays)).toEqual([0, 4, 10]);
    expect(p.who).toBe("Retail shoppers who have bought Sassy");
    expect(p.startsWhen).toBe("1 day after their first order");
    expect(p.stopsWhen).toContain("they place an order");
  });

  it("does not brand-filter wholesale, and says so", () => {
    const p = planAutomation({ brand: "ni", audience: "wholesale", starts: "last_order", daysAfter: 75, restartOnReorder: true, waits: [0, 10] });
    expect(p.trigger_config.brand).toBeUndefined();
    expect(p.trigger_config.reenroll_on_new_order).toBe(true);
    expect(p.notes.join(" ")).toContain("can't be narrowed to one brand");
  });

  it("takes in only newly at-risk customers unless the backlog was asked for", () => {
    const fresh = planAutomation({ brand: "both", audience: "wholesale", starts: "at_risk", waits: [0] });
    expect(fresh.trigger_type).toBe("status_change");
    expect(fresh.trigger_config).toMatchObject({ status_target: "at_risk", lookback_days: 30 });
    const all = planAutomation({ brand: "both", audience: "wholesale", starts: "at_risk", includeBacklog: true, waits: [0] });
    expect(all.trigger_config.lookback_days).toBe(0);
    expect(all.notes.join(" ")).toContain("EVERY at-risk customer");
  });

  it("makes a dated send a one-off that doesn't stop on an order", () => {
    const p = planAutomation({ brand: "ni", audience: "d2c", starts: "date", startDate: "2027-02-01", repeats: "annually", waits: [0, 3] });
    expect(p.trigger_type).toBe("date");
    expect(p.trigger_config).toMatchObject({ scheduled_at: "2027-02-01", recurring: "annually" });
    expect(p.trigger_config.exit_on_order).toBeUndefined();
    expect(p.trigger_config.flow_kind).toBeUndefined();
    expect(() => planAutomation({ brand: "ni", audience: "d2c", starts: "date", waits: [0] })).toThrow(/date/);
  });

  it("refuses an automation with no emails and tidies odd numbers", () => {
    expect(() => planAutomation({ brand: "ni", audience: "d2c", starts: "manual", waits: [] })).toThrow(/at least one email/);
    const p = planAutomation({ brand: "ni", audience: "d2c", starts: "manual", priority: 99, stopAfterDays: 30.4, waits: [-3, 2.6] });
    expect(p.delays).toEqual([0, 3]);
    expect(p.trigger_config).toMatchObject({ priority: 10, exit_after_days: 30 });
  });

  it("names the other journeys that reach the same people and who goes first", () => {
    const plan = planAutomation({ brand: "sassy", audience: "d2c", starts: "first_order", priority: 3, waits: [0] });
    const others = [
      { id: "a", name: "Sassy D2C Drip", enabled: true, trigger_type: "order_event", trigger_config: { audience: "d2c", priority: 1 } },
      { id: "b", name: "D2C Reorder", enabled: false, trigger_type: "order_event", trigger_config: { audience: "d2c", priority: 6 } },
      { id: "c", name: "Wholesale At Risk", enabled: true, trigger_type: "status_change", trigger_config: { audience: "wholesale" } },
      { id: "d", name: "Spring blast", enabled: true, trigger_type: "date", trigger_config: { audience: "d2c" } },
    ];
    const o = overlapsWith(plan, others);
    expect(o.map((x) => x.name)).toEqual(["Sassy D2C Drip", "D2C Reorder"]);
    expect(o[0].effect).toContain("goes first");
    expect(o[1].effect).toContain("is paused");
  });
});
