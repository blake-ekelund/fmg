import { describe, it, expect } from "vitest";
import { fishbowlCustomerPo, orderRef, storefrontPoRefs } from "../storefrontOrder";

describe("fishbowlCustomerPo", () => {
  const mt = (over: Record<string, unknown> = {}) =>
    ({ id: "o1", source: "markettime", external_ref: "32850850", external_po: "22604073", ...over }) as never;

  it("uses the RETAILER's PO for MarketTime, not the recordID", () => {
    // What ops keys by hand; the recordID is our own internal key.
    expect(fishbowlCustomerPo(mt())).toBe("22604073-MKTTIME");
  });

  it("keeps the retailer PO exactly as the retailer wrote it", () => {
    expect(fishbowlCustomerPo(mt({ external_po: "219-6258218N" }))).toBe("219-6258218N-MKTTIME");
    expect(fishbowlCustomerPo(mt({ external_po: "Jd2701775" }))).toBe("Jd2701775-MKTTIME");
  });

  it("trims a padded PO", () => {
    expect(fishbowlCustomerPo(mt({ external_po: "  JD917 " }))).toBe("JD917-MKTTIME");
  });

  it("falls back to the recordID when there is no retailer PO", () => {
    expect(fishbowlCustomerPo(mt({ external_po: null }))).toBe("32850850-MKTTIME");
    expect(fishbowlCustomerPo(mt({ external_po: "  " }))).toBe("32850850-MKTTIME");
    expect(fishbowlCustomerPo(mt({ external_po: "—" }))).toBe("32850850-MKTTIME");
  });

  it("falls back rather than putting free text in the PO box", () => {
    // People type notes into the PO field; those must not become an identifier.
    for (const junk of ["See Special Instructions", "n/a!", "PO #123 (rush)", "ab"]) {
      expect(fishbowlCustomerPo(mt({ external_po: junk }))).toBe("32850850-MKTTIME");
    }
  });

  it("leaves Faire on its display id — that IS the retailer-facing id", () => {
    expect(
      fishbowlCustomerPo({ id: "o2", source: "faire", external_ref: "WV7RMBPNK4" } as never),
    ).toBe("WV7RMBPNK4-FAIRE");
  });

  it.each([
    ["sassy", "SASSY-1042", "1042-SA"],
    ["ni", "NI-1042", "1042-NI"],
  ])("keeps the %s portal ref and recognizes it as the earlier Fishbowl key", (store, legacy, po) => {
    const order = { id: "o3", store, number: 1042, source: "storefront", channel: "d2c" };
    expect(fishbowlCustomerPo(order)).toBe("D2C-" + po);
    expect(orderRef(order)).toBe(legacy);
    expect(storefrontPoRefs(order)).toEqual({ po: "D2C-" + po, previous: [po, legacy] });
    expect(fishbowlCustomerPo({ ...order, source: null, channel: "wholesale" })).toBe("B2B-" + po);
    expect(fishbowlCustomerPo({ ...order, channel: undefined })).toBe(po);
  });

  it("never applies a website suffix to imported orders tagged with a store", () => {
    const order = { id: "o4", store: "ni", number: 7, external_ref: "ABC123XYZ0" };
    expect(fishbowlCustomerPo({ ...order, source: "faire" })).toBe("ABC123XYZ0-FAIRE");
    expect(fishbowlCustomerPo({ ...order, source: "markettime", external_po: "1234" })).toBe("1234-MKTTIME");
    expect(fishbowlCustomerPo({ ...order, source: "prebook" })).toBe("ABC123XYZ0-PREBOOK");
    expect(storefrontPoRefs({ ...order, source: "markettime" })).toBeNull();
  });

  it("preserves the legacy reference for rows without a number or a known store", () => {
    expect(fishbowlCustomerPo({ id: "ab123456-def", store: "ni", number: null })).toBe("ab123456");
    expect(fishbowlCustomerPo({ id: "o5", store: null, number: 1042 })).toBe("SO-1042");
  });
});
