import { describe, it, expect } from "vitest";
import {
  estimateRowsForOrder,
  nextFreeSoNumber,
  soNumBase,
  SALES_ORDER_IMPORT_HEADER,
  formatPhone,
  parseCustomerTerritory,
  applyTerritory,
  paymentTermsFor,
  applyQuickBooksClass,
  QB_CLASS_FALLBACK,
  FB_TERMS,
} from "../fishbowlEstimate";
import type { StorefrontOrder } from "../storefrontOrder";

const col = (name: string) => SALES_ORDER_IMPORT_HEADER.indexOf(name as never);

function makeOrder(over: Partial<StorefrontOrder> = {}): StorefrontOrder {
  return {
    id: "o1",
    created_at: "2026-08-21T12:00:00Z",
    channel: "wholesale",
    status: "new",
    business_name: "MARTIN BOOT CO",
    contact_name: "Danielle Martin",
    email: "daniellemartin@martinboot.com",
    ship_to: { name: "Martin Boot Co", line1: "1001 West Joe Harvey", city: "Hobbs", state: "NM", postal_code: "88240", country: "US" },
    bill_to: null,
    items: [{ line_no: 1, part: "410-00-02", name: "Gift Set", quantity: 4, price: 11, total: 44 }],
    shipping: 0,
    tax: 0,
    discount: 0,
    total: 44,
    ...over,
  } as unknown as StorefrontOrder;
}

/** The trailing line's [typeId, productNumber]. */
function lastLine(order: StorefrontOrder): [string, string] {
  const { rows } = estimateRowsForOrder(order, "MARTIN BOOT CO");
  const last = rows[rows.length - 1];
  return [last[col("SOItemTypeID")], last[col("ProductNumber")]];
}

const noteOf = (order: StorefrontOrder) =>
  estimateRowsForOrder(order, "MARTIN BOOT CO").rows[1][col("Note")];

describe("estimateRowsForOrder", () => {
  describe("trailing line: Shipping vs Subtotal", () => {
    it.each(["faire", "markettime"])(
      "%s orders end with a Subtotal line, not Shipping",
      (source) => {
        const [typeId, product] = lastLine(makeOrder({ source } as never));
        expect(typeId).toBe("40");
        // A Subtotal line carries no product — Fishbowl computes the value.
        expect(product).toBe("");
      },
    );

    it("storefront orders keep their Shipping line", () => {
      const [typeId, product] = lastLine(makeOrder({ source: null } as never));
      expect(typeId).toBe("60");
      expect(product).toBe("Shipping");
    });

    it("carries the storefront shipping amount through", () => {
      const { rows } = estimateRowsForOrder(
        makeOrder({ source: null, shipping: 8.95 } as never),
        "MARTIN BOOT CO",
      );
      const last = rows[rows.length - 1];
      expect(last[col("ProductPrice")]).toBe("8.95");
    });

    it("folds a gift-mailer upcharge into the Shipping line and names it", () => {
      const { rows } = estimateRowsForOrder(
        makeOrder({ source: null, shipping: 8.95, packaging: 2.5 } as never),
        "MARTIN BOOT CO",
      );
      const ship = rows.slice(1).filter((r) => r[col("SOItemTypeID")] === "60");
      expect(ship).toHaveLength(1);
      expect(ship[0][col("ProductPrice")]).toBe("11.45");
      expect(ship[0][col("ProductDescription")]).toMatch(/GIFT MAILER \$2\.50/);
    });

    it("still flags a free gift mailer for the packer", () => {
      const { rows } = estimateRowsForOrder(
        makeOrder({ source: null, shipping: 0, packaging: 0, gift_mailer: true } as never),
        "MARTIN BOOT CO",
      );
      const last = rows[rows.length - 1];
      expect(last[col("ProductPrice")]).toBe("0.00");
      expect(last[col("ProductDescription")]).toMatch(/GIFT MAILER free/);
    });

    it("leaves the Shipping line plain without a gift mailer", () => {
      const { rows } = estimateRowsForOrder(
        makeOrder({ source: null, shipping: 0 } as never),
        "MARTIN BOOT CO",
      );
      const last = rows[rows.length - 1];
      expect(last[col("ProductDescription")]).toBe("Shipping");
      expect(last[col("ProductPrice")]).toBe("0.00");
    });

    it("never emits both a Shipping and a Subtotal line", () => {
      for (const source of ["faire", "markettime", null]) {
        const { rows } = estimateRowsForOrder(makeOrder({ source } as never), "MARTIN BOOT CO");
        const types = rows.slice(1).map((r) => r[col("SOItemTypeID")]);
        expect(types.filter((t) => t === "40" || t === "60")).toHaveLength(1);
      }
    });
  });

  describe("TaxRateName", () => {
    // Faire and MarketTime remit sales tax themselves, so the SO must not imply
    // we collected any. "None" is also Fishbowl's default rate.
    it.each(["faire", "markettime"])("%s orders take None", (source) => {
      const { rows } = estimateRowsForOrder(makeOrder({ source } as never), "MARTIN BOOT CO");
      expect(rows[1][col("TaxRateName")]).toBe("None");
    });

    // The storefront collects MN tax through Stripe and rides the exact amount
    // as its own line, so it keeps the 0% ".COM Tax" rate.
    it("storefront orders keep .COM Tax", () => {
      const { rows } = estimateRowsForOrder(makeOrder({ source: null } as never), "MARTIN BOOT CO");
      expect(rows[1][col("TaxRateName")]).toBe(".COM Tax");
    });

    it("marketplace orders carry no tax line at all", () => {
      const { rows } = estimateRowsForOrder(
        makeOrder({ source: "faire", tax: 0 } as never),
        "MARTIN BOOT CO",
      );
      expect(rows.slice(1).map((r) => r[col("SOItemTypeID")])).not.toContain("70");
    });
  });

  describe("Note", () => {
    // The Details tab is ops' scratch space — we put nothing in it at all.
    it("drops our own boilerplate and the customer email", () => {
      const note = noteOf(makeOrder({ source: null, note: null } as never));
      expect(note).toBe("");
      expect(note).not.toContain("pushed automatically");
      expect(note).not.toContain("@");
    });

    it.each([
      ["storefront", null, "Please ship by the 1st"],
      ["faire", "faire", "Faire order NJB3Z5USFJ (NEW) — imported by faire-order-sync."],
      ["markettime", "markettime", "MarketTime order 32653873 — imported by markettime sync."],
    ])("sends an empty Note for %s orders even when one exists", (_label, source, note) => {
      expect(noteOf(makeOrder({ source, note } as never))).toBe("");
    });
  });

  it("still stamps provenance where it belongs, not in the Note", () => {
    const { rows } = estimateRowsForOrder(
      makeOrder({ source: "markettime", external_ref: "32653873" } as never),
      "MARTIN BOOT CO",
    );
    expect(rows[1][col("CF-Order Source")]).toBe("MARKETTIME");
    expect(rows[1][col("PONum")]).toContain("32653873");
  });
});

describe("SO number allocation", () => {
  describe("soNumBase", () => {
    it.each([
      ["24701", 24701],
      ["24700 - 10.26 SHIP", 24700],
      ["24688 - SHIP 10/1", 24688],
      ["24269 SHIP 1.27", 24269],
      ["24684 BARS", 24684],
      ["24699-BO - SHIP 10/1", 24699],
      ["24667-CR", 24667],
      ["197504-BO", 197504],
      ["  24702  ", 24702],
    ])("reads %j as %i", (num, expected) => {
      expect(soNumBase(num)).toBe(expected);
    });

    it.each(["TEST", "BO-10747", "BO-2869 - ADDED ITEM", ""])(
      "returns null for %j, which has no leading number",
      (num) => expect(soNumBase(num)).toBeNull(),
    );

    // A fixed 5-char slice breaks on both ends of the real data: 3- and
    // 4-digit numbers exist today, and 6-digit ones are coming.
    it("is not a fixed-width prefix", () => {
      expect(soNumBase("990 SHIP 1.1")).toBe(990);
      expect(soNumBase("123456 - SHIP")).toBe(123456);
    });
  });

  describe("nextFreeSoNumber", () => {
    it("increments past a plain number", () => {
      expect(nextFreeSoNumber(24701, ["24701"])).toBe(24702);
    });

    // The reported bug: CS appends a ship date, the old exact-match check saw
    // 24702 as free, and a second SO was minted on the same base.
    it("treats a ship-date-suffixed number as taken", () => {
      expect(nextFreeSoNumber(24701, ["24701", "24702 - SHIP 11.1"])).toBe(24703);
    });

    it("walks past a whole run of suffixed numbers", () => {
      const existing = ["24701", "24702 - SHIP 11.1", "24703 BARS", "24704-BO", "24705 SHIP 12.7"];
      expect(nextFreeSoNumber(24701, existing)).toBe(24706);
    });

    it("skips a base already shared by a BO/CR sibling", () => {
      expect(nextFreeSoNumber(24698, ["24699", "24699-BO - SHIP 10/1"])).toBe(24700);
    });

    it("ignores numbers below the baseline", () => {
      expect(nextFreeSoNumber(24701, ["24200", "24699 SHIP 1.1"])).toBe(24702);
    });

    // The trap in taking a plain MAX over leading digits: one stray 6-digit
    // number would carry the whole sequence off to 197505.
    it("is unmoved by a far-away outlier", () => {
      expect(nextFreeSoNumber(24701, ["24701", "197504-BO"])).toBe(24702);
    });

    it("ignores numbers with no leading digits", () => {
      expect(nextFreeSoNumber(24701, ["TEST", "BO-10747", "24701"])).toBe(24702);
    });

    it("throws rather than scanning forever", () => {
      const wall = Array.from({ length: 1200 }, (_, i) => String(24701 + i + 1));
      expect(() => nextFreeSoNumber(24701, wall)).toThrow(/free Fishbowl SO number/);
    });
  });

  describe("formatPhone", () => {
    // The three shapes the channels actually hand us.
    it("punctuates the bare digits the storefront sends", () => {
      expect(formatPhone("3617298778")).toBe("361-729-8778");
    });

    it("drops the country code off Faire/MarketTime E.164", () => {
      expect(formatPhone("+19104095874")).toBe("910-409-5874");
      expect(formatPhone("17016803007")).toBe("701-680-3007");
    });

    // Every one of these punctuations is in the DB today, including the
    // unbalanced paren someone fat-fingered.
    it("restyles what CS already punctuated", () => {
      expect(formatPhone("(952) 466-7417")).toBe("952-466-7417");
      expect(formatPhone("612.805.1966")).toBe("612-805-1966");
      expect(formatPhone("612 236 3036")).toBe("612-236-3036");
      expect(formatPhone("206) 234-7678")).toBe("206-234-7678");
      expect(formatPhone("+1 210-347-2453")).toBe("210-347-2453");
    });

    it("leaves an already-canonical number untouched", () => {
      expect(formatPhone("952-466-7417")).toBe("952-466-7417");
    });

    it("keeps a real extension and drops a placeholder one", () => {
      expect(formatPhone("7404228480/8477")).toBe("740-422-8480 x8477");
      expect(formatPhone("(229) 794-8129  Ext. 0000")).toBe("229-794-8129");
    });

    // Free text lands in this column constantly — mangling it would destroy
    // the only note someone left on the order.
    it("leaves anything that isn't a plain number alone", () => {
      expect(formatPhone("NA")).toBe("NA");
      expect(formatPhone("GEORGE BANO")).toBe("GEORGE BANO");
      expect(formatPhone("BARB@SWFYACHTS.COM")).toBe("BARB@SWFYACHTS.COM");
      expect(formatPhone("443465267")).toBe("443465267");
      expect(formatPhone("  612   236  3036  x2 ")).toBe("612-236-3036 x2");
    });

    it("won't guess the grouping of a foreign number", () => {
      expect(formatPhone("+44 20 7946 0958")).toBe("+44 20 7946 0958");
      expect(formatPhone("+33 6 12 34 56 78")).toBe("+33 6 12 34 56 78");
    });

    it("is empty for a missing phone", () => {
      expect(formatPhone(null)).toBe("");
      expect(formatPhone("   ")).toBe("");
    });

    it("reaches the SO import row", () => {
      const { rows } = estimateRowsForOrder(
        makeOrder({ phone: "3617298778" }),
        "MARTIN BOOT CO",
      );
      expect(rows[1][col("Phone")]).toBe("361-729-8778");
    });
  });

  // Real customFields blobs copied off this instance's customer records.
  const CF_FULL = JSON.stringify({
    "1": { name: "Territory Agency", type: "Text", value: "BLONDE COMET" },
    "2": { name: "Customer Since", type: "Text", value: "5/2/2019" },
    "4": { name: "Territory Code", type: "Text", value: "101" },
    "5": { name: "Territory Sales Rep Name", type: "Text", value: "CRAIG SEWARD" },
  });

  describe("parseCustomerTerritory", () => {
    it("reads agency, code and rep off the blob", () => {
      expect(parseCustomerTerritory(CF_FULL)).toEqual({
        agency: "BLONDE COMET",
        code: "101",
        rep: "CRAIG SEWARD",
      });
    });

    // Fishbowl stores "NA" in a field nobody filled in — 1 of the 400 sampled
    // customers has exactly this shape.
    it("treats Fishbowl's \"NA\" filler as empty", () => {
      const cf = JSON.stringify({
        "1": { name: "Territory Agency", type: "Text", value: "BLONDE COMET" },
        "4": { name: "Territory Code", type: "Text", value: "101" },
        "5": { name: "Territory Sales Rep Name", type: "Text", value: "NA" },
      });
      expect(parseCustomerTerritory(cf)).toEqual({
        agency: "BLONDE COMET",
        code: "101",
        rep: null,
      });
    });

    it("matches on field name, not the numeric key", () => {
      const renumbered = JSON.stringify({
        "77": { name: "Territory Agency", type: "Text", value: "SEWARD" },
        "88": { name: "Territory Code", type: "Text", value: "200" },
      });
      const t = parseCustomerTerritory(renumbered);
      expect(t.agency).toBe("SEWARD");
      expect(t.code).toBe("200");
    });

    it("is all-null for junk, empty or missing input", () => {
      const none = { agency: null, code: null, rep: null };
      expect(parseCustomerTerritory(null)).toEqual(none);
      expect(parseCustomerTerritory("")).toEqual(none);
      expect(parseCustomerTerritory("not json")).toEqual(none);
      expect(parseCustomerTerritory("[1,2,3]")).toEqual(none);
      expect(parseCustomerTerritory('{"1":null}')).toEqual(none);
    });
  });

  describe("applyTerritory", () => {
    const build = () => estimateRowsForOrder(makeOrder(), "MARTIN BOOT CO").rows;

    it("stamps all six custom fields plus Salesman", () => {
      const rows = applyTerritory(
        build(),
        parseCustomerTerritory(CF_FULL),
        new Set(["BLONDE COMET"]),
      );
      const r = rows[1];
      expect(r[col("CF-Territory Agency")]).toBe("BLONDE COMET");
      expect(r[col("CF-Order Agency")]).toBe("BLONDE COMET");
      expect(r[col("CF-Territory Code")]).toBe("101");
      expect(r[col("CF-Order Agency Code")]).toBe("101");
      expect(r[col("CF-Territory Sales Rep Name")]).toBe("CRAIG SEWARD");
      expect(r[col("CF-Order Rep")]).toBe("CRAIG SEWARD");
      expect(r[col("Salesman")]).toBe("BLONDE COMET");
    });

    // Salesman must match a Fishbowl username exactly or the import rejects
    // the row, so an agency with no user of its own keeps "admin".
    it("leaves Salesman alone when the agency has no Fishbowl user", () => {
      const rows = applyTerritory(build(), parseCustomerTerritory(CF_FULL), new Set(["SEWARD"]));
      expect(rows[1][col("Salesman")]).toBe("admin");
      expect(rows[1][col("CF-Territory Agency")]).toBe("BLONDE COMET");
    });

    it("falls back per field, not all-or-nothing", () => {
      const partial = { agency: "SEWARD", code: null, rep: null };
      const rows = applyTerritory(build(), partial, new Set(["SEWARD"]));
      expect(rows[1][col("CF-Territory Agency")]).toBe("SEWARD");
      expect(rows[1][col("CF-Territory Code")]).toBe("100"); // house default kept
      expect(rows[1][col("CF-Territory Sales Rep Name")]).toBe("JULIE EKELUND");
    });

    it("is a no-op for a customer with no territory at all", () => {
      const before = build();
      const after = applyTerritory(build(), { agency: null, code: null, rep: null });
      expect(after).toEqual(before);
    });

    it("stamps every line, not just the first", () => {
      const order = makeOrder({
        items: [
          { line_no: 1, part: "A", name: "A", quantity: 1, price: 1, total: 1 },
          { line_no: 2, part: "B", name: "B", quantity: 1, price: 1, total: 1 },
        ],
      } as Partial<StorefrontOrder>);
      const rows = applyTerritory(
        estimateRowsForOrder(order, "MARTIN BOOT CO").rows,
        parseCustomerTerritory(CF_FULL),
      );
      for (const r of rows.slice(1)) expect(r[col("CF-Order Agency")]).toBe("BLONDE COMET");
      expect(rows[0][col("CF-Order Agency")]).toBe("CF-Order Agency"); // header intact
    });
  });

  describe("paymentTermsFor", () => {
    it("books Faire under its own terms, never plain NET 30", () => {
      expect(paymentTermsFor(makeOrder({ source: "faire" } as Partial<StorefrontOrder>)))
        .toBe(FB_TERMS.faireNet30);
    });

    it("Faire's own terms win over anything captured on the order", () => {
      const o = makeOrder({ source: "faire", payment_terms: "CREDIT CARD" } as Partial<StorefrontOrder>);
      expect(paymentTermsFor(o)).toBe(FB_TERMS.faireNet30);
    });

    it("honours terms captured on the order", () => {
      const o = makeOrder({ source: "markettime", payment_terms: "CREDIT CARD" } as Partial<StorefrontOrder>);
      expect(paymentTermsFor(o)).toBe(FB_TERMS.creditCard);
    });

    // Unclassified MarketTime text stores null; NET 30 is the recoverable error.
    it("falls back to NET 30 when nothing was captured", () => {
      expect(paymentTermsFor(makeOrder({ payment_terms: null } as Partial<StorefrontOrder>)))
        .toBe(FB_TERMS.net30);
      expect(paymentTermsFor(makeOrder({ payment_terms: "  " } as Partial<StorefrontOrder>)))
        .toBe(FB_TERMS.net30);
    });

    it("reaches the SO import row", () => {
      const o = makeOrder({ source: "markettime", payment_terms: "CREDIT CARD" } as Partial<StorefrontOrder>);
      const { rows } = estimateRowsForOrder(o, "MARTIN BOOT CO");
      expect(rows[1][col("PaymentTerms")]).toBe("CREDIT CARD");
    });
  });
});

describe("QuickBooks class", () => {
  const order = makeOrder();

  it("builds rows with the WEB fallback before the customer is known", () => {
    const { rows } = estimateRowsForOrder(order, "MARTIN BOOT CO");
    expect(rows[1][col("QuickBooksClassName")]).toBe(QB_CLASS_FALLBACK);
  });

  it("stamps the customer's own class over the fallback", () => {
    const { rows } = estimateRowsForOrder(order, "CHINOOK WINDS CASINO");
    applyQuickBooksClass(rows, "CASINOS");
    for (const row of rows.slice(1)) {
      expect(row[col("QuickBooksClassName")]).toBe("CASINOS");
    }
  });

  it("stamps the LINE class too — Fishbowl does not inherit it on import", () => {
    const { rows } = estimateRowsForOrder(order, "CHINOOK WINDS CASINO");
    expect(rows[1][col("ItemQuickBooksClassName")]).toBe("");
    applyQuickBooksClass(rows, "CASINOS");
    for (const row of rows.slice(1)) {
      expect(row[col("ItemQuickBooksClassName")]).toBe("CASINOS");
    }
  });

  it("covers every line, including shipping and tax", () => {
    const { rows } = estimateRowsForOrder(
      makeOrder({ shipping: 12, tax: 3.5, discount: 5 }),
      "MARTIN BOOT CO",
    );
    applyQuickBooksClass(rows, "GIFT");
    expect(rows.length).toBeGreaterThan(3);
    expect(rows.slice(1).every((r) => r[col("QuickBooksClassName")] === "GIFT")).toBe(true);
  });

  it("leaves the rows alone when the customer carries no class", () => {
    const { rows } = estimateRowsForOrder(order, "MARTIN BOOT CO");
    applyQuickBooksClass(rows, null);
    applyQuickBooksClass(rows, "  ");
    expect(rows[1][col("QuickBooksClassName")]).toBe(QB_CLASS_FALLBACK);
  });

  it("passes 'None' through — it is a real class in this instance", () => {
    const { rows } = estimateRowsForOrder(order, "MARTIN BOOT CO");
    applyQuickBooksClass(rows, "None");
    expect(rows[1][col("QuickBooksClassName")]).toBe("None");
  });
});

describe("Customer PO on the import rows", () => {
  const poOf = (order: StorefrontOrder) => {
    const { poNum, rows } = estimateRowsForOrder(order, "MARTIN BOOT CO");
    // The column and the returned dedupe key must never disagree.
    expect(rows[1][col("PONum")]).toBe(poNum);
    return poNum;
  };

  it("sends the RETAILER's PO for a MarketTime order", () => {
    expect(
      poOf(makeOrder({ source: "markettime", external_ref: "32850850", external_po: "22604073" })),
    ).toBe("22604073-MKTTIME");
  });

  it("falls back to the MarketTime recordID when no retailer PO came through", () => {
    expect(
      poOf(makeOrder({ source: "markettime", external_ref: "32850850", external_po: null })),
    ).toBe("32850850-MKTTIME");
  });

  it("leaves Faire on its own ref", () => {
    expect(poOf(makeOrder({ source: "faire", external_ref: "WV7RMBPNK4" }))).toBe("WV7RMBPNK4-FAIRE");
  });

  it.each(["wholesale", "d2c"])("sends the website suffix in Customer PO for %s", (channel) => {
    const order = { channel, source: "storefront", number: 1042 };
    const prefix = channel === "d2c" ? "D2C" : "B2B";
    expect(poOf(makeOrder({ ...order, store: "sassy" }))).toBe(`${prefix}-1042-SA`);
    expect(poOf(makeOrder({ ...order, store: "ni" }))).toBe(`${prefix}-1042-NI`);
  });
});
