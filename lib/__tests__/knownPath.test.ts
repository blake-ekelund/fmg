import { describe, expect, it } from "vitest";
import { getAllowedPaths, isKnownPath } from "@/components/navConfig";

describe("route guard: unknown pages show the 404", () => {
  it("knows real pages and their sub-pages", () => {
    expect(isKnownPath("/dashboard")).toBe(true);
    expect(isKnownPath("/storefronts/purchases/abc")).toBe(true);
    expect(isKnownPath("/integrations")).toBe(true);
  });
  it("doesn't know typos, so they aren't redirected", () => {
    expect(isKnownPath("/dashbord")).toBe(false);
    expect(isKnownPath("/nope/at/all")).toBe(false);
  });
  it("a real page a role can't open is still known (and redirected)", () => {
    expect(isKnownPath("/integrations") && !getAllowedPaths("marketing").includes("/integrations")).toBe(true);
  });
});

describe("the page guard: the most specific page decides", () => {
  it("Karen's role can't open these, even under a page she can", async () => {
    const { canOpenPath } = await import("@/components/navConfig");
    for (const p of ["/key-dates", "/reports", "/reports/abc", "/inventory/purchasing", "/marketing/blog", "/marketing/social", "/storefronts/website"]) {
      expect(canOpenPath("operations", p)).toBe(false);
    }
    expect(canOpenPath("operations", "/inventory")).toBe(true);
    expect(canOpenPath("operations", "/customer-service")).toBe(true);
    expect(canOpenPath("operations", "/dashboard")).toBe(true);
  });
  it("owners keep everything; reps stay in the portal", async () => {
    const { canOpenPath } = await import("@/components/navConfig");
    expect(canOpenPath("owner", "/inventory/purchasing")).toBe(true);
    expect(canOpenPath("owner", "/reports")).toBe(true);
    expect(canOpenPath("rep", "/portal/orders")).toBe(true);
    expect(canOpenPath("rep", "/dashboard")).toBe(false);
    expect(canOpenPath("sales", "/sales-team/portal-preview")).toBe(false);
  });
});
