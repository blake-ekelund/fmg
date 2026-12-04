import { describe, expect, it } from "vitest";
import { allEmails, firstEmail, looksShared, maskEmail, matchesAnOrder, normalizeOrderRef } from "@/lib/wholesaleProofRules";

describe("wholesaleProof", () => {
  describe("maskEmail", () => {
    it("keeps the first letters and the ending, hides the rest", () => {
      expect(maskEmail("Julie@BlushHanger.com")).toBe("j••••@b••••••••.com");
    });
    it("never shows a short name whole", () => {
      expect(maskEmail("jo@ab.co")).toBe("j••@a••.co");
    });
    it("gives nothing for something that isn't an address", () => {
      expect(maskEmail("call the shop")).toBeNull();
      expect(maskEmail("")).toBeNull();
    });
  });

  describe("firstEmail", () => {
    it("reads a plain address", () => {
      expect(firstEmail(" Julie@BlushHanger.com ")).toBe("julie@blushhanger.com");
    });
    it("takes the first of several packed into the field", () => {
      expect(firstEmail("ASHERIDAN@BLAKEHURST.COM>;<AP@BLAKEHURST.COM")).toBe("asheridan@blakehurst.com");
      expect(firstEmail("a@x.com; b@x.com")).toBe("a@x.com");
      expect(firstEmail("<a@shop.co.uk>;<b@shop.co.uk>")).toBe("a@shop.co.uk");
    });
    it("gives nothing when there's no address", () => {
      expect(firstEmail("call the shop")).toBeNull();
      expect(firstEmail(null)).toBeNull();
    });
  });

  describe("allEmails", () => {
    it("lists every address in the field", () => {
      expect(allEmails("A@X.COM>;<AP@X.COM")).toEqual(["a@x.com", "ap@x.com"]);
      expect(allEmails("Jo@Home.net")).toEqual(["jo@home.net"]);
      expect(allEmails(null)).toEqual([]);
    });
    it("lets an exact check refuse a look-alike", () => {
      // "jo@home.net" is inside "mojo@home.net" as text, but isn't that address.
      expect(allEmails("mojo@home.net").includes("jo@home.net")).toBe(false);
      expect(allEmails("jo@home.network.com").includes("jo@home.net")).toBe(false);
    });
  });

  describe("looksShared", () => {
    const order = (billtoname: string, email: string) => ({ billtoname, email });
    it("spots a customer that holds many different people's orders", () => {
      expect(
        looksShared([
          order("Marissa Walsh", "m@gmail.com"),
          order("Polly Lemmon", "p@gmail.com"),
          order("Kendra Gregory", "k@gmail.com"),
          order("Marcia Guthrie", "g@myctl.net"),
        ]),
      ).toBe(true);
    });
    it("leaves a real shop alone, even with a few buyers and a renamed bill-to", () => {
      expect(
        looksShared([
          order("BLUSH HANGER THE", "owner@blush.com"),
          order("Blush Hanger, The", "OWNER@BLUSH.COM"),
          order("BLUSH HANGER - MESA", "buyer@blush.com"),
          order("BLUSH HANGER THE", "ap@blush.com>;<owner@blush.com"),
          order("BLUSH HANGER THE", "new@blush.com"),
          order("BLUSH HANGER THE", "other@blush.com"),
        ]),
      ).toBe(false);
    });
    it("leaves a chain alone: many stores and buyers, one name on nearly every order", () => {
      const chain = [
        ...Array.from({ length: 30 }, (_, i) => order("HEB Grocery Co Accounts Payable", `buyer${i % 6}@heb.com`)),
        order("Central Market/546 Plano", "plano@heb.com"),
        order("Central Market/552 Dallas", "dallas@heb.com"),
        order("Central Market/55 Southlake", "southlake@heb.com"),
      ];
      expect(looksShared(chain)).toBe(false);
    });
    it("still spots a parking customer where test orders outnumber any one shopper", () => {
      expect(
        looksShared([
          order("Test Order", "me@example.com"),
          order("Test Order", "me@example.com"),
          order("Test Order", "me@example.com"),
          order("Marissa Walsh", "m@gmail.com"),
          order("Polly Lemmon", "p@gmail.com"),
          order("Kendra Gregory", "k@gmail.com"),
          order("Marcia Guthrie", "g@myctl.net"),
          order("Lori Dolan", "l@gmail.com"),
        ]),
      ).toBe(true);
    });
    it("is not shared with no orders at all", () => {
      expect(looksShared([])).toBe(false);
    });
  });

  describe("normalizeOrderRef", () => {
    it("drops labels, punctuation and leading zeros", () => {
      expect(normalizeOrderRef("SO# 0045-123")).toBe("45123");
      expect(normalizeOrderRef("invoice 45123")).toBe("45123");
      expect(normalizeOrderRef(" 45123 ")).toBe("45123");
      expect(normalizeOrderRef("Order: ni-204")).toBe("NI204");
    });
    it("keeps a reference that only starts with those letters", () => {
      expect(normalizeOrderRef("SOLAR-88")).toBe("SOLAR88");
    });
  });

  describe("matchesAnOrder", () => {
    const orders = [
      { num: "45123", customerpo: "PHONE" },
      { num: "46001", customerpo: "PO-778812" },
      { num: "46050", customerpo: "12" },
    ];
    it("accepts one of the customer's order numbers, however it's typed", () => {
      expect(matchesAnOrder("45123", orders)).toBe(true);
      expect(matchesAnOrder("so #45123", orders)).toBe(true);
    });
    it("accepts a real PO number", () => {
      expect(matchesAnOrder("778812", orders)).toBe(true);
    });
    it("refuses a PO anyone could guess", () => {
      expect(matchesAnOrder("phone", orders)).toBe(false);
      expect(matchesAnOrder("12", orders)).toBe(false);
    });
    it("refuses another number, a near miss and an empty answer", () => {
      expect(matchesAnOrder("45124", orders)).toBe(false);
      expect(matchesAnOrder("4512", orders)).toBe(false);
      expect(matchesAnOrder("", orders)).toBe(false);
      expect(matchesAnOrder("so", orders)).toBe(false);
    });
  });
});
