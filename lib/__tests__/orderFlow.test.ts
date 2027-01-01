import { describe, expect, it } from "vitest";
import { canOpenPath, getNavForRole, isKnownPath } from "@/components/navConfig";
import { appDirectory } from "@/lib/appDirectory";
import { appliesTo, flowFor, flowSteps, manualSteps, pathIds, warehouse, warehousePaths, type StepId } from "@/lib/orderFlow";

describe("order flow", () => {
  it("joins every path at the bank and keeps Amazon out of the Point B queue", () => {
    for (const path of pathIds) {
      const ids = flowFor(path);
      expect(ids.at(-1)).toBe("bank");
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids.filter((id) => warehouse.includes(id))).toEqual(path === "amazon" ? [] : warehouse);
    }
    expect(appliesTo("stripe")).toEqual(["d2c", "wholesale"]);
    expect(appliesTo("issue")).toEqual(warehousePaths);
    expect(flowFor("amazon")).toEqual(["fba", "report", "upload", "book", "amazonCash", "bank"]);
  });

  it("keeps checkout, post-shipment billing and marketplace collection separate", () => {
    expect(flowFor("d2c")[0]).toBe("checkout");
    expect(flowFor("d2c")).not.toContain("bill");
    const wholesale = flowFor("wholesale");
    expect(wholesale.indexOf("bill")).toBeGreaterThan(wholesale.indexOf("tracking"));
    expect(flowSteps.bill.mode).toBe("configured");
    expect(flowSteps.confirmFaire.mode).toBe("configured");
    expect(flowSteps.confirmMT.mode).toBe("manual");
    expect(manualSteps("markettime")).toContain("mtCash");
    expect(manualSteps("faire")).not.toContain("mtCash");
  });

  it("covers every node and lists manual work and exceptions once", () => {
    const ids = Object.keys(flowSteps) as StepId[];
    expect(new Set(pathIds.flatMap(flowFor))).toEqual(new Set(ids));
    const work = manualSteps("all");
    expect(new Set(work).size).toBe(work.length);
    for (const id of ids) {
      const step = flowSteps[id];
      if (step.mode === "manual" || step.task) expect(work).toContain(id);
      if (step.href) expect(isKnownPath(step.href.split("?")[0])).toBe(true);
    }
  });

  it("uses Orders access and preserves separate Amazon Payments permission", () => {
    const page = "/storefronts/order-flow";
    for (const role of ["owner", "admin", "operations", "marketing", "sales", "user", "rep", "investor", null] as const) {
      expect(canOpenPath(role, page)).toBe(canOpenPath(role, "/storefronts/purchases"));
    }
    expect(appDirectory(getNavForRole("operations"), "", "Fishbowl flowchart")[0].items[0].href).toBe(page);
    expect(canOpenPath("owner", flowSteps.upload.href!, false)).toBe(false);
    expect(canOpenPath("owner", flowSteps.upload.href!, true)).toBe(true);
  });
});
