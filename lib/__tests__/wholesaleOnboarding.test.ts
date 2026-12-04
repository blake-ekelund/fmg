import { describe, expect, it } from "vitest";
import { channelFlag, channelFor, customerClassFor, customerImportRows, fishbowlCustomerName, nextCustomerNumber, CUSTOMER_IMPORT_HEADER } from "../fishbowlCustomer";
import { invoiceDueDate, invoiceLinesFromSo } from "../wholesaleInvoice";
import { WEB_ORDER_CUSTOM_FIELDS } from "../territoryInference";

const col = (n: string) => CUSTOMER_IMPORT_HEADER.indexOf(n as never);
const territory = { agency: "KEITH SMITH", code: "190", basis: "state" as const, agree: 79, of: 84 };
const bill = { line1: "12 Main St", line2: "Suite 4", city: "Austin", state: "tx", postal_code: "78701", country: "US" };

describe("customerImportRows", () => {
  it("builds one Main address row with the house defaults and territory", () => {
    const rows = customerImportRows(
      { businessName: "  Sweet  Pea Boutique ", contactName: "Pat", email: "pat@shop.com", phone: "(512) 555-0100", businessType: "Gift Shop", billTo: bill, shipTo: { ...bill, line2: "suite 4" } },
      territory,
      { number: "1496", salesman: "KEITH SMITH", today: new Date(2026, 11, 3) },
    );
    expect(rows).toHaveLength(2); // header + one address (ship-to is the same place)
    const r = rows[1];
    expect(r[col("Name")]).toBe("SWEET PEA BOUTIQUE");
    expect(r[col("AddressType")]).toBe("50");
    expect(r[col("Address")]).toBe("12 Main St\nSuite 4");
    expect(r[col("State")]).toBe("TX");
    expect(r[col("Country")]).toBe("UNITED STATES");
    expect(r[col("Main")]).toBe("512-555-0100");
    expect(r[col("PaymentTerms")]).toBe("NET 30");
    expect(r[col("Group")]).toBe("GIFT LIST");
    expect(r[col("QuickBooksClassName")]).toBe("GIFT");
    expect(r[col("TaxExempt")]).toBe("true");
    expect(r[col("Salesman")]).toBe("KEITH SMITH");
    expect(r[col("Number")]).toBe("1496");
    expect(r[col("CF-Territory Agency")]).toBe("KEITH SMITH");
    expect(r[col("CF-Territory Code")]).toBe("190");
    expect(r[col("CF-Territory Sales Rep Name")]).toBe("KEITH SMITH");
    expect(r[col("CF-Customer Since")]).toBe("12/3/2026");
  });

  it("adds a ship-to row when it's a different place", () => {
    const rows = customerImportRows(
      { businessName: "Shop", contactName: "", email: "a@b.c", billTo: bill, shipTo: { line1: "9 Dock Rd", city: "Austin", state: "TX", postal_code: "78702" } },
      territory,
      { number: "1", salesman: "NI HOUSE" },
    );
    expect(rows).toHaveLength(3);
    expect(rows[2][col("AddressType")]).toBe("10");
    expect(rows[2][col("Address")]).toBe("9 Dock Rd");
  });

  it("files salons and spas under SALON/SPA", () => {
    expect(customerClassFor("Spa / wellness")).toEqual({ group: "SALON/SPA", qbClass: "SALON/SPA" });
    expect(customerClassFor("Salon")).toEqual({ group: "SALON/SPA", qbClass: "SALON/SPA" });
    expect(customerClassFor(null)).toEqual({ group: "GIFT LIST", qbClass: "GIFT" });
    expect(fishbowlCustomerName("The  General store")).toBe("THE GENERAL STORE");
  });
});

describe("channelFor / channelFlag", () => {
  it("reads the store's business types into Fishbowl channels", () => {
    expect(channelFor("Gift shop / boutique")).toBe("GIFT");
    expect(channelFor("Hospital gift shop")).toBe("HOSPITAL");
    expect(channelFor("Pharmacy")).toBe("PHARMACY");
    expect(channelFor("Salon / spa")).toBe("SALON/SPA");
    expect(channelFor("Florist / garden center")).toBe("FLOWER");
    expect(channelFor("Grocery / natural foods")).toBe("NAT/GROCERY");
    expect(channelFor("Hardware / general store")).toBe("HARDWARE");
    expect(channelFor("Casino / resort / hotel shop")).toBe("CASINOS");
    expect(channelFor("Car wash")).toBe("CARWASH");
  });

  it("doesn't guess when the shop didn't say", () => {
    expect(channelFor("Something else")).toBeNull();
    expect(channelFor("Online retailer")).toBeNull();
    expect(channelFor(null)).toBeNull();
  });

  it("leaves a gift shop and a salon unflagged", () => {
    expect(channelFlag("Gift shop / boutique")).toEqual({ bookedAs: "GIFT", said: "GIFT", flagged: false });
    expect(channelFlag("Salon / spa").flagged).toBe(false);
    expect(channelFlag("Boutique / specialty retail").flagged).toBe(false);
  });

  it("flags a shop booked as GIFT that is something else, or didn't say", () => {
    expect(channelFlag("Pharmacy")).toEqual({ bookedAs: "GIFT", said: "PHARMACY", flagged: true });
    expect(channelFlag("Hospital gift shop")).toEqual({ bookedAs: "GIFT", said: "HOSPITAL", flagged: true });
    expect(channelFlag("Something else")).toEqual({ bookedAs: "GIFT", said: null, flagged: true });
    expect(channelFlag(null).flagged).toBe(true);
  });
});

describe("nextCustomerNumber", () => {
  it("continues ops' recent sequence, not the legacy max, and skips taken numbers", () => {
    expect(nextCustomerNumber(["1495", "1494", "14141x", ""], new Set(["1496"]))).toBe("1497");
  });
});

describe("web order fields", () => {
  it("are the house values Blake specified", () => {
    expect(WEB_ORDER_CUSTOM_FIELDS).toEqual({
      "Order Agency": "NI HOUSE", "Order Rep": "NOT REP ASSIGNED", "Order Source": "WEB", "Order Agency Code": "100",
    });
  });
});

describe("invoiceLinesFromSo", () => {
  it("bills sale, discount, shipping and tax lines; skips subtotal, kit headers, notes and $0 lines", () => {
    const lines = invoiceLinesFromSo([
      { productNum: "124-00-01", description: "Mini Hand Creme UPC816141017599", qtyOrdered: 6, unitPrice: 5, totalPrice: 30, typeId: 10 },
      { productNum: "512-01-99", description: "Display PREPACK", qtyOrdered: 1, unitPrice: 0, totalPrice: 0, typeId: 80 },
      { productNum: ".COM DISCOUNTS", description: "Welcome", qtyOrdered: 1, unitPrice: -3, totalPrice: -3, typeId: 31 },
      { productNum: "", description: "Subtotal", qtyOrdered: 1, unitPrice: 0, totalPrice: 27, typeId: 40 },
      { productNum: "Shipping", description: "Shipping", qtyOrdered: 1, unitPrice: 12.4, totalPrice: 12.4, typeId: 60 },
    ]);
    expect(lines).toEqual([
      { description: "124-00-01 — Mini Hand Creme × 6 @ $5.00", amountCents: 3000 },
      { description: ".COM DISCOUNTS — Welcome", amountCents: -300 },
      { description: "Shipping", amountCents: 1240 },
    ]);
  });

  it("is due 30 days after ship, but never sooner than a week out", () => {
    const now = new Date("2026-12-03T00:00:00Z");
    expect(invoiceDueDate("2026-12-01T00:00:00Z", now).toISOString().slice(0, 10)).toBe("2026-12-31");
    expect(invoiceDueDate("2026-10-01T00:00:00Z", now).toISOString().slice(0, 10)).toBe("2026-12-10");
  });
});

import { fishbowlLineQty } from "../fishbowlEstimate";

describe("fishbowlLineQty", () => {
  it("sends storefront case lines to Fishbowl as eaches at the unit price", () => {
    expect(fishbowlLineQty({ form: "case · 12 units", quantity: 2, price: 60 })).toEqual({ quantity: 24, price: "5.00" });
    expect(fishbowlLineQty({ form: "case · 8 units", quantity: 1, price: 35 })).toEqual({ quantity: 8, price: "4.375" });
  });
  it("leaves everything else alone", () => {
    expect(fishbowlLineQty({ form: "Tester unit", quantity: 1, price: 4 })).toEqual({ quantity: 1, price: "4.00" });
    expect(fishbowlLineQty({ form: "Case of 6", quantity: 3, price: 30 })).toEqual({ quantity: 3, price: "30.00" });
    expect(fishbowlLineQty({ form: null, quantity: 5, price: 2.5 })).toEqual({ quantity: 5, price: "2.50" });
  });
});
