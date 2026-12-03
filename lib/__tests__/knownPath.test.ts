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
