import { describe, expect, it } from "vitest";
import { checkDigitOk, descriptionFor, landed, plainText, planLines, selectionProblem, type FmgValues, type SiteValues } from "../marketplacePushRules";

const site = (over: Partial<SiteValues> = {}): SiteValues => ({
  description: "Old text.",
  wholesale: 6,
  retail: 12,
  sharedBy: 1,
  priceRegions: 1,
  currency: "USD",
  ...over,
});
const fmg = (over: Partial<FmgValues> = {}): FmgValues => ({ description: "New text.", wholesale: 6, retail: 12, ...over });
const line = (ls: ReturnType<typeof planLines>, f: string) => ls.find((l) => l.field === f)!;

describe("descriptions", () => {
  it("changes a description that reads differently", () => {
    const l = line(planLines("faire", fmg(), site()), "description");
    expect(l.action).toBe("change");
    expect(l.to).toBe("New text.");
    expect(l.limit).toBe("9 of 3,000 characters");
  });
  it("leaves text that differs only in punctuation, case or spacing", () => {
    expect(line(planLines("faire", fmg({ description: "old  TEXT" }), site()), "description").action).toBe("same");
  });
  it("skips when FMG has nothing", () => {
    expect(line(planLines("markettime", fmg({ description: "  " }), site()), "description").action).toBe("skip");
  });
  it("sends MarketTime one line and Faire the paragraphs", () => {
    expect(descriptionFor("markettime", "One.\n\nTwo.\r\nThree.")).toBe("One. Two. Three.");
    expect(descriptionFor("faire", "One.\n\nTwo.")).toBe("One.\n\nTwo.");
  });
  it("blocks text over the site's cap, at the exact boundary", () => {
    const at = "a".repeat(1000);
    expect(line(planLines("markettime", fmg({ description: at }), site()), "description").action).toBe("change");
    const over = line(planLines("markettime", fmg({ description: at + "a" }), site()), "description");
    expect(over.action).toBe("blocked");
    expect(over.reason).toContain("1,000");
    expect(line(planLines("faire", fmg({ description: at + "a" }), site()), "description").action).toBe("change");
    expect(line(planLines("faire", fmg({ description: "a".repeat(3001) }), site()), "description").action).toBe("blocked");
  });
  it("blocks a Faire listing whose description several products share", () => {
    expect(line(planLines("faire", fmg(), site({ sharedBy: 9 })), "description").action).toBe("blocked");
    expect(line(planLines("markettime", fmg(), site({ sharedBy: 9 })), "description").action).toBe("change");
  });
});

describe("prices", () => {
  it("is the same to the cent", () => {
    expect(line(planLines("faire", fmg({ retail: 12.004 }), site()), "retail").action).toBe("same");
  });
  it("changes, rounded to cents", () => {
    const l = line(planLines("markettime", fmg({ retail: 13.999 }), site()), "retail");
    expect(l.action).toBe("change");
    expect(l.to).toBe(14);
  });
  it("skips when FMG has no price or zero", () => {
    expect(line(planLines("faire", fmg({ wholesale: null }), site()), "wholesale").action).toBe("skip");
    expect(line(planLines("faire", fmg({ wholesale: 0 }), site()), "wholesale").action).toBe("skip");
  });
  it("fills a price the site is missing, without a warning", () => {
    const l = line(planLines("markettime", fmg({ retail: 24 }), site({ retail: 0 })), "retail");
    expect(l.action).toBe("change");
    expect(l.warning).toBeUndefined();
  });
  it("warns on a large move but still allows it", () => {
    const l = line(planLines("markettime", fmg({ wholesale: 132, retail: 264 }), site({ wholesale: 11 })), "wholesale");
    expect(l.action).toBe("change");
    expect(l.warning).toContain("large change");
    expect(line(planLines("faire", fmg({ retail: 13 }), site()), "retail").warning).toBeUndefined();
  });
  it("blocks an absurd price", () => {
    expect(line(planLines("faire", fmg({ retail: 10_001 }), site()), "retail").action).toBe("blocked");
  });
  it("blocks Faire prices it can't safely replace", () => {
    expect(line(planLines("faire", fmg({ retail: 14 }), site({ priceRegions: 2 })), "retail").action).toBe("blocked");
    expect(line(planLines("faire", fmg({ retail: 14 }), site({ priceRegions: 0 })), "retail").action).toBe("blocked");
    expect(line(planLines("faire", fmg({ retail: 14 }), site({ currency: "CAD" })), "retail").action).toBe("blocked");
    expect(line(planLines("markettime", fmg({ retail: 14 }), site({ priceRegions: 0, currency: null })), "retail").action).toBe("change");
  });
});

describe("choosing what to push", () => {
  const lines = planLines("faire", fmg({ wholesale: 7, retail: 14 }), site());
  it("accepts changeable fields", () => {
    expect(selectionProblem(lines, ["description", "wholesale", "retail"])).toBeNull();
  });
  it("refuses nothing chosen, unchanged, skipped and blocked fields", () => {
    expect(selectionProblem(lines, [])).toContain("at least one");
    const same = planLines("faire", fmg(), site());
    expect(selectionProblem(same, ["wholesale"])).toContain("already matches");
    expect(selectionProblem(planLines("faire", fmg({ description: "" }), site()), ["description"])).toContain("no description");
    expect(selectionProblem(planLines("faire", fmg(), site({ sharedBy: 2 })), ["description"])).toContain("share one description");
  });
  it("refuses a choice that leaves wholesale at or above retail", () => {
    const ls = planLines("faire", fmg({ wholesale: 13, retail: 26 }), site());
    expect(selectionProblem(ls, ["wholesale"])).toContain("below retail");
    expect(selectionProblem(ls, ["wholesale", "retail"])).toBeNull();
    expect(selectionProblem(ls, ["retail"])).toBeNull();
  });
  it("doesn't judge the pair when the site has no retail price and none is pushed", () => {
    const ls = planLines("markettime", fmg({ wholesale: 7, retail: null }), site({ retail: 0 }));
    expect(selectionProblem(ls, ["wholesale"])).toBeNull();
  });
});

describe("UPC", () => {
  it("is offered for both sites", () => {
    expect(planLines("markettime", fmg(), site()).map((l) => l.field)).toContain("upc");
    expect(planLines("faire", fmg(), site()).map((l) => l.field)).toContain("upc");
  });
  it("goes to Faire as a GTIN: fills a missing one, leaves a matching one", () => {
    const fill = line(planLines("faire", fmg({ upc: "816141018732" }), site({ upc: "" })), "upc");
    expect(fill.action).toBe("change");
    expect(fill.warning).toMatch(/not removed/);
    expect(line(planLines("faire", fmg({ upc: "816141018732" }), site({ upc: "012345678905" })), "upc").warning).toBeUndefined();
    expect(line(planLines("faire", fmg({ upc: "816141018732" }), site({ upc: "0816141018732" })), "upc").action).toBe("same");
    expect(line(planLines("faire", fmg({ upc: null }), site({ upc: "816141018732" })), "upc").action).toBe("skip");
  });
  it("refuses what Faire would: a wrong length or a wrong check digit", () => {
    expect(checkDigitOk("012345678905")).toBe(true);
    expect(checkDigitOk("4006381333931")).toBe(true);
    expect(checkDigitOk("96385074")).toBe(true);
    expect(checkDigitOk("816141018733")).toBe(false);
    expect(line(planLines("faire", fmg({ upc: "816141018733" }), site()), "upc").action).toBe("blocked");
    expect(line(planLines("faire", fmg({ upc: "8161410187" }), site()), "upc").action).toBe("blocked");
    expect(line(planLines("faire", fmg({ upc: "8161-4101-8732" }), site()), "upc").action).toBe("blocked");
    // MarketTime keeps its looser rule.
    expect(line(planLines("markettime", fmg({ upc: "816141018733" }), site()), "upc").action).toBe("change");
  });
  it("changes a different barcode and fills a missing one", () => {
    expect(line(planLines("markettime", fmg({ upc: "816141017384" }), site({ upc: "816141010000" })), "upc").action).toBe("change");
    expect(line(planLines("markettime", fmg({ upc: "816141017384" }), site({ upc: "" })), "upc").action).toBe("change");
  });
  it("treats leading zeros and spacing as the same barcode", () => {
    expect(line(planLines("markettime", fmg({ upc: "816141017384" }), site({ upc: "0816141017384" })), "upc").action).toBe("same");
    expect(line(planLines("markettime", fmg({ upc: " 816141017384 " }), site({ upc: "8161 4101 7384" })), "upc").action).toBe("same");
  });
  it("skips when FMG has none and blocks what isn't 8 to 14 digits", () => {
    expect(line(planLines("markettime", fmg({ upc: null }), site({ upc: "816141017384" })), "upc").action).toBe("skip");
    expect(line(planLines("markettime", fmg(), site()), "upc").action).toBe("skip");
    expect(line(planLines("markettime", fmg({ upc: "8161-4101" }), site()), "upc").action).toBe("blocked");
    expect(line(planLines("markettime", fmg({ upc: "1234567" }), site()), "upc").action).toBe("blocked");
    expect(line(planLines("markettime", fmg({ upc: "123456789012345" }), site()), "upc").action).toBe("blocked");
  });
  it("can be chosen on its own without the price check getting in the way", () => {
    const ls = planLines("markettime", fmg({ upc: "816141017384" }), site());
    expect(selectionProblem(ls, ["upc"])).toBeNull();
  });
});

describe("plain text", () => {
  it("turns FMG's rich text into what the sites store", () => {
    expect(plainText("<p>Soft &amp; calm.</p><ul><li>One</li><li>Two</li></ul>")).toBe("Soft & calm.\n• One\n• Two");
    expect(plainText(null)).toBe("");
  });
});

describe("read-back", () => {
  it("matches money to the cent and text as read", () => {
    expect(landed({ kind: "money" }, 12, 12.0)).toBe(true);
    expect(landed({ kind: "money" }, 12, 12.01)).toBe(false);
    expect(landed({ kind: "money" }, 12, null)).toBe(false);
    expect(landed({ kind: "text" }, "A new line.\n", "A new line.")).toBe(true);
    expect(landed({ kind: "text" }, "A new line.", "Old")).toBe(false);
  });
});
