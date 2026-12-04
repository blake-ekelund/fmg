import type { InferredTerritory } from "@/lib/territoryInference";
import { newCustomerCustomFields } from "@/lib/territoryInference";

/**
 * A new wholesale customer as Fishbowl's `Customers` CSV import wants it.
 *
 * Fishbowl's REST API can't POST a customer on this instance; like sales
 * orders, creation goes through the CSV import (`POST /api/import/Customers`),
 * whose columns are exactly what `GET /api/export/Customers` emits (read live
 * 2026-12-03). One row per address, the customer's own fields repeated.
 *
 * House conventions, read off the customers ops set up in Oct–Nov 2026 and the
 * full list (5,928 rows):
 *  - Group "GIFT LIST" / QuickBooks class "GIFT" for shops (3,835 / 2,748),
 *    "SALON/SPA" for salons and spas.
 *  - Salesman = the territory agency's own Fishbowl user (JG2HI, KEITH SMITH…).
 *  - TaxRate None + TaxExempt true (wholesale buys for resale).
 *  - ShippingTerms "Prepaid & Billed", Carrier RATESHOP / DOMESTIC,
 *    Priority 3-Normal, Status Normal, IssuableStatus Always.
 *  - PaymentTerms "NET 30" (Blake, 2026-12-03).
 *  - AddressType 50 = the main address (every customer has one), 10 = ship-to,
 *    20 = bill-to. We send the bill-to as Main, and the ship-to as type 10 only
 *    when it differs.
 */

export const CUSTOMER_IMPORT_HEADER = [
  "Name", "AddressName", "AddressContact", "AddressType", "IsDefault", "Address",
  "City", "State", "Zip", "Country", "Residential", "Main", "Home", "Work",
  "Mobile", "Fax", "Email", "Pager", "Web", "Other", "Group", "CreditLimit",
  "Status", "Active", "TaxRate", "Salesman", "DefaultPriority", "Number",
  "PaymentTerms", "TaxExempt", "TaxExemptNumber", "URL", "CarrierName",
  "CarrierService", "ShippingTerms", "AlertNotes", "QuickBooksClassName",
  "ToBeEmailed", "ToBePrinted", "IssuableStatus", "CF-Territory Agency",
  "CF-Territory Code", "CF-Territory Sales Rep Name", "CF-Customer Since",
  "CF-Customer Number", "CF-Historic Sales Data",
] as const;

export type CustomerAddressInput = {
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postal_code: string;
  country?: string | null;
};

export type NewCustomerInput = {
  businessName: string;
  contactName: string;
  email: string;
  phone?: string | null;
  website?: string | null;
  taxId?: string | null;
  businessType?: string | null;
  billTo: CustomerAddressInput;
  shipTo?: CustomerAddressInput | null;
};

/** Fishbowl names are upper case by house habit (and that's how the matcher
 *  and every push look them up). Collapses whitespace; keeps punctuation. */
export const fishbowlCustomerName = (businessName: string): string =>
  businessName.trim().replace(/\s+/g, " ").toUpperCase();

/** Salons and spas have their own group and class; everything else is a shop. */
export function customerClassFor(businessType: string | null | undefined): {
  group: string;
  qbClass: string;
} {
  const t = (businessType ?? "").toLowerCase();
  if (/salon|spa|wellness/.test(t)) return { group: "SALON/SPA", qbClass: "SALON/SPA" };
  return { group: "GIFT LIST", qbClass: "GIFT" };
}

/**
 * The Fishbowl channel a shop's business type (picked at sign-up on the Sassy /
 * NI stores) belongs in. Null when it's blank, "Something else", or an older
 * label that doesn't say.
 */
export function channelFor(businessType: string | null | undefined): string | null {
  const t = (businessType ?? "").toLowerCase();
  if (/hospital/.test(t)) return "HOSPITAL";
  if (/pharmac|drug ?store/.test(t)) return "PHARMACY";
  if (/salon|spa|wellness/.test(t)) return "SALON/SPA";
  if (/flor|flower|garden center|nursery/.test(t)) return "FLOWER";
  if (/grocer|natural foods|co-?op/.test(t)) return "NAT/GROCERY";
  if (/hardware|general store/.test(t)) return "HARDWARE";
  if (/casino|resort|hotel/.test(t)) return "CASINOS";
  if (/car ?wash/.test(t)) return "CARWASH";
  if (/gift|boutique|specialty retail/.test(t)) return "GIFT";
  return null;
}

/**
 * Does someone need to look at this shop's channel? A new wholesale shop is
 * created in Fishbowl as GIFT by default (SALON/SPA for a salon or spa —
 * customerClassFor). When the shop told us it's something else — a pharmacy,
 * a hospital gift shop — or didn't say, it's still booked as GIFT, and this is
 * the flag for staff to set the right channel in Fishbowl.
 */
export function channelFlag(businessType: string | null | undefined): {
  bookedAs: string;
  /** The channel their answer points to; null = they didn't say. */
  said: string | null;
  flagged: boolean;
} {
  const bookedAs = customerClassFor(businessType).qbClass;
  const said = channelFor(businessType);
  return { bookedAs, said, flagged: said !== bookedAs };
}

const country = (c?: string | null): string => {
  const v = (c ?? "").trim().toUpperCase();
  if (!v || v === "US" || v === "USA" || v === "UNITED STATES") return "UNITED STATES";
  if (v === "CA") return "CANADA";
  return v;
};

const street = (a: CustomerAddressInput) =>
  [a.line1, a.line2].map((s) => (s ?? "").trim()).filter(Boolean).join("\n");

const sameAddress = (a: CustomerAddressInput, b: CustomerAddressInput) =>
  street(a).toLowerCase() === street(b).toLowerCase() &&
  a.city.trim().toLowerCase() === b.city.trim().toLowerCase() &&
  a.postal_code.replace(/\s/g, "").slice(0, 5) === b.postal_code.replace(/\s/g, "").slice(0, 5);

/** ###-###-#### — the house phone shape (see fishbowlEstimate formatPhone). */
export const fishbowlPhone = (p?: string | null): string => {
  const d = (p ?? "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : (p ?? "").trim();
};

export function customerImportRows(
  input: NewCustomerInput,
  territory: InferredTerritory,
  opts: { number: string; salesman: string; today?: Date },
): string[][] {
  const name = fishbowlCustomerName(input.businessName);
  const cls = customerClassFor(input.businessType);
  const cf = newCustomerCustomFields(territory, opts.today);

  const base: Record<string, string> = {
    Name: name,
    AddressContact: input.contactName.trim() || name,
    IsDefault: "true",
    Residential: "false",
    Main: fishbowlPhone(input.phone),
    Email: input.email.trim().toUpperCase(),
    Web: (input.website ?? "").trim(),
    Group: cls.group,
    CreditLimit: "0",
    Status: "Normal",
    Active: "true",
    TaxRate: "None",
    Salesman: opts.salesman,
    DefaultPriority: "3-Normal",
    Number: opts.number,
    PaymentTerms: "NET 30",
    TaxExempt: "true",
    TaxExemptNumber: (input.taxId ?? "").trim(),
    CarrierName: "RATESHOP",
    CarrierService: "DOMESTIC",
    ShippingTerms: "Prepaid & Billed",
    QuickBooksClassName: cls.qbClass,
    ToBeEmailed: "true",
    ToBePrinted: "true",
    IssuableStatus: "Always",
    "CF-Territory Agency": cf["Territory Agency"],
    "CF-Territory Code": cf["Territory Code"],
    "CF-Territory Sales Rep Name": cf["Territory Sales Rep Name"],
    "CF-Customer Since": cf["Customer Since"],
  };

  const addressRow = (a: CustomerAddressInput, type: "50" | "10", label: string) => {
    const values: Record<string, string> = {
      ...base,
      AddressName: label,
      AddressType: type,
      Address: street(a),
      City: a.city.trim(),
      State: a.state.trim().toUpperCase(),
      Zip: a.postal_code.trim(),
      Country: country(a.country),
    };
    return CUSTOMER_IMPORT_HEADER.map((h) => values[h] ?? "");
  };

  const rows: string[][] = [[...CUSTOMER_IMPORT_HEADER], addressRow(input.billTo, "50", "Main Address")];
  if (input.shipTo && !sameAddress(input.billTo, input.shipTo)) {
    rows.push(addressRow(input.shipTo, "10", "Ship To"));
  }
  return rows;
}

/**
 * The next customer Number. Ops numbers new customers in a running sequence
 * (1487…1495 across Oct–Nov 2026) that sits far below the legacy numbers
 * (up to 14141), so "max + 1" over everything would jump to the old series.
 * Take the numbers of the most recently created customers, continue from the
 * highest, and step past any that are taken.
 */
export function nextCustomerNumber(recent: string[], taken: ReadonlySet<string>): string {
  const nums = recent.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0);
  let next = (nums.length ? Math.max(...nums) : 0) + 1;
  while (taken.has(String(next))) next += 1;
  return String(next);
}
