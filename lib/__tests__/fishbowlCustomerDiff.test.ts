import { describe, expect, it } from "vitest";
import { applyCustomerUpdates, compareCustomer, mainRowIndex } from "../fishbowlCustomerDiff";

const header = ["Name", "AddressName", "AddressContact", "AddressType", "IsDefault", "Address", "City", "State", "Zip", "Main", "Email", "Other", "Salesman"];
const main = ["BLUSH HANGER THE", "Main Address", "BLUSH HANGER THE", "50", "true", "21044 EAST AQUARIUS", "QUEEN CREEK", "AZ", "85142", "928-978-0616", "BLUSHHANGER@YAHOO.COM", "MONICA VAUGHN", "SALES PRODUCERS"];
const shipTo = ["BLUSH HANGER THE", "Ship To", "BLUSH HANGER THE", "10", "false", "9 DOCK RD", "MESA", "AZ", "85201", "", "", "", "SALES PRODUCERS"];
const table = { header, rows: [shipTo, main] };

const signup = {
  businessName: "Blake's Store",
  contactName: "Blake",
  email: "blake@shop.com",
  phone: "(612) 670-3050",
  billTo: { line1: "21044 E Aquarius", city: "Queen Creek", state: "az", postal_code: "85142" },
};

describe("compareCustomer", () => {
  it("lists what differs, name shown but not updatable; same address isn't a difference", () => {
    expect(mainRowIndex(table)).toBe(1);
    const d = compareCustomer(table, signup);
    expect(d.map((x) => [x.field, x.fishbowl, x.signup, x.updatable])).toEqual([
      ["name", "BLUSH HANGER THE", "Blake's Store", false],
      ["buyer", "MONICA VAUGHN", "Blake", true],
      ["email", "BLUSHHANGER@YAHOO.COM", "blake@shop.com", true],
      ["phone", "928-978-0616", "612-670-3050", true],
    ]);
  });

  it("flags a moved bill-to and ignores matching values", () => {
    const d = compareCustomer(table, {
      businessName: "The Blush Hanger",
      contactName: "monica vaughn",
      email: "blushhanger@yahoo.com",
      phone: "1-928-978-0616",
      billTo: { line1: "500 W Main St", line2: "Ste 2", city: "Mesa", state: "AZ", postal_code: "85201" },
    });
    expect(d).toEqual([
      {
        field: "address",
        label: "Bill-to address",
        fishbowl: "21044 EAST AQUARIUS, QUEEN CREEK, AZ 85142",
        signup: "500 W Main St, Ste 2, Mesa, AZ 85201",
        updatable: true,
      },
    ]);
  });
});

describe("applyCustomerUpdates", () => {
  it("changes only the picked fields on the Main Address row", () => {
    const rows = applyCustomerUpdates(table, signup, ["email", "buyer", "name"]);
    expect(rows[0]).toEqual(shipTo);
    const col = (c: string) => rows[1][header.indexOf(c)];
    expect(col("Email")).toBe("BLAKE@SHOP.COM");
    expect(col("Other")).toBe("BLAKE");
    expect(col("Name")).toBe("BLUSH HANGER THE"); // never renamed
    expect(col("Main")).toBe("928-978-0616"); // not picked
    expect(col("Salesman")).toBe("SALES PRODUCERS");
  });

  it("writes the buyer where the record keeps it", () => {
    const r = [...main];
    r[header.indexOf("Other")] = "";
    r[header.indexOf("AddressContact")] = "JANE DOE";
    const rows = applyCustomerUpdates({ header, rows: [r] }, signup, ["buyer", "address", "phone"]);
    expect(rows[0][header.indexOf("AddressContact")]).toBe("BLAKE");
    expect(rows[0][header.indexOf("Other")]).toBe("");
    expect(rows[0][header.indexOf("Address")]).toBe("21044 E Aquarius");
    expect(rows[0][header.indexOf("State")]).toBe("AZ");
    expect(rows[0][header.indexOf("Main")]).toBe("612-670-3050");
  });
});
