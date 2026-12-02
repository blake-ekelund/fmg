import { describe, expect, it } from "vitest";
import { actionPatch, actionProblem, cancelReminders, cancelRemindersFor } from "@/lib/orderActions";

const NOW = "2026-12-02T15:00:00.000Z";

describe("archive and cancel", () => {
  it("archiving records who, so a Sync leaves it alone", () => {
    expect(actionPatch("archive", {}, "julie@x.com", null, NOW)).toEqual({ archived_at: NOW, archived_by: "julie@x.com" });
    expect(actionPatch("unarchive", {}, "julie@x.com", null, NOW)).toEqual({ archived_at: null, archived_by: null });
  });

  it("cancelling keeps when, who and why; undoing puts the status back", () => {
    expect(actionPatch("cancel", { status: "new" }, "julie@x.com", "  Customer changed their mind ", NOW)).toEqual({
      status: "cancelled",
      cancelled_at: NOW,
      cancelled_by: "julie@x.com",
      cancel_reason: "Customer changed their mind",
    });
    expect(actionPatch("uncancel", { tracking_code: "1Z9" }, "j", null, NOW).status).toBe("shipped");
    expect(actionPatch("uncancel", {}, "j", null, NOW).status).toBe("new");
    expect(actionProblem("cancel", { status: "cancelled" })).toMatch(/already/);
    expect(actionProblem("uncancel", { status: "new" })).toMatch(/isn't/);
  });

  it("says what cancelling here doesn't do", () => {
    expect(cancelReminders({ source: "faire", fishbowl_entered_at: NOW, fishbowl_estimate_num: 25531 })).toEqual([
      "Void SO 25531 in Fishbowl. FMG can't change orders there.",
      "Cancel it on Faire as well. This only stops it in FMG.",
    ]);
    expect(cancelReminders({ channel: "d2c", payment_status: "paid", tracking_code: "9400" })).toEqual([
      "It has already shipped. Cancelling here doesn't stop the parcel.",
      "Refund the customer if they paid. Cancelling doesn't refund them.",
    ]);
    expect(cancelReminders({ channel: "d2c", payment_status: "unpaid" })).toEqual([]);
    expect(
      cancelRemindersFor([
        { source: "faire", fishbowl_entered_at: NOW, fishbowl_estimate_num: 1 },
        { source: "faire", fishbowl_entered_at: NOW, fishbowl_estimate_num: 2 },
        { channel: "d2c", payment_status: "paid" },
      ]),
    ).toEqual([
      "Void in Fishbowl: SO 1, SO 2. FMG can't change orders there.",
      "Cancel 2 orders on Faire as well.",
      "Refund the customer who paid. Cancelling doesn't refund them.",
    ]);
  });
});
