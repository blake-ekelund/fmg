/**
 * How a wholesale sign-up differs from the Fishbowl customer it's being linked
 * to — and the edit that brings Fishbowl up to date. Pure (no Fishbowl or
 * database calls), so it's testable; lib/fishbowl.ts does the export/import.
 *
 * The sign-up is the freshest information we get about a shop: Fishbowl often
 * has a past buyer, an old email, or the owner's name. Julie sees each
 * difference when she confirms the link and picks which ones to send.
 *
 * Works on the rows `GET /api/export/Customers` emits for one customer (header
 * + one row per address). Fishbowl's own convention, read off live records:
 * the default "Main Address" row (AddressType 50) carries the phone (Main),
 * Email and the buyer — in Other, with AddressContact repeating the shop name,
 * or in AddressContact itself.
 *
 * The business NAME is shown but never sent: it's the customer's key in
 * Fishbowl and its name in QuickBooks, so a rename is done by hand.
 */

import { sameStreet, zip5 } from "@/lib/addressMatch";
import { fishbowlPhone } from "@/lib/fishbowlCustomer";

export type CompareField = "name" | "buyer" | "email" | "phone" | "address";

export const UPDATABLE_FIELDS: CompareField[] = ["buyer", "email", "phone", "address"];

export type SignupDetails = {
  businessName: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  billTo: { line1: string; line2?: string | null; city: string; state: string; postal_code: string } | null;
};

export type CustomerDiff = {
  field: CompareField;
  label: string;
  fishbowl: string;
  signup: string;
  /** False for the name: shown, changed by hand. */
  updatable: boolean;
};

type Table = { header: string[]; rows: string[][] };

const get = (t: Table, row: string[], col: string) => {
  const i = t.header.indexOf(col);
  return i < 0 ? "" : String(row[i] ?? "").trim();
};

/** The default Main Address row (type 50), else the first 50, else the first. */
export function mainRowIndex(t: Table): number {
  const i = t.rows.findIndex((r) => get(t, r, "AddressType") === "50" && /^true$/i.test(get(t, r, "IsDefault")));
  if (i >= 0) return i;
  const j = t.rows.findIndex((r) => get(t, r, "AddressType") === "50");
  return j >= 0 ? j : t.rows.length ? 0 : -1;
}

const nameKey = (s: string) => s.toUpperCase().replace(/^THE\s+|\s+THE$/g, "").replace(/[^A-Z0-9]/g, "");
const digits = (s: string) => s.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");

/** Where this record keeps the buyer: Other, or AddressContact when that isn't
 *  just the shop name again. */
function buyerColumn(t: Table, row: string[]): "Other" | "AddressContact" {
  const contact = get(t, row, "AddressContact");
  if (get(t, row, "Other")) return "Other";
  if (contact && nameKey(contact) !== nameKey(get(t, row, "Name"))) return "AddressContact";
  return "Other";
}

const oneLineAddress = (street: string, city: string, state: string, zip: string) =>
  [street.replace(/\n+/g, ", "), [city, [state, zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")]
    .filter(Boolean)
    .join(", ");

export function compareCustomer(t: Table, s: SignupDetails): CustomerDiff[] {
  const at = mainRowIndex(t);
  if (at < 0) return [];
  const row = t.rows[at];
  const out: CustomerDiff[] = [];

  const name = get(t, row, "Name");
  if (s.businessName?.trim() && nameKey(s.businessName) !== nameKey(name)) {
    out.push({ field: "name", label: "Business name", fishbowl: name, signup: s.businessName.trim(), updatable: false });
  }

  const buyer = get(t, row, buyerColumn(t, row));
  const signupBuyer = s.contactName?.trim() ?? "";
  if (signupBuyer && signupBuyer.toUpperCase() !== buyer.toUpperCase() && nameKey(signupBuyer) !== nameKey(name)) {
    out.push({ field: "buyer", label: "Buyer", fishbowl: buyer, signup: signupBuyer, updatable: true });
  }

  const email = get(t, row, "Email");
  const signupEmail = s.email?.trim() ?? "";
  if (signupEmail && signupEmail.toLowerCase() !== email.toLowerCase()) {
    out.push({ field: "email", label: "Email", fishbowl: email, signup: signupEmail, updatable: true });
  }

  const phone = get(t, row, "Main");
  const signupPhone = s.phone?.trim() ?? "";
  if (digits(signupPhone).length >= 10 && digits(signupPhone) !== digits(phone)) {
    out.push({ field: "phone", label: "Phone", fishbowl: phone, signup: fishbowlPhone(signupPhone), updatable: true });
  }

  if (s.billTo?.line1?.trim()) {
    const street = get(t, row, "Address");
    const same =
      sameStreet(street.split("\n")[0], s.billTo.line1) &&
      zip5(get(t, row, "Zip")) === zip5(s.billTo.postal_code);
    if (!same) {
      out.push({
        field: "address",
        label: "Bill-to address",
        fishbowl: oneLineAddress(street, get(t, row, "City"), get(t, row, "State"), get(t, row, "Zip")),
        signup: oneLineAddress(
          [s.billTo.line1, s.billTo.line2].map((x) => (x ?? "").trim()).filter(Boolean).join("\n"),
          s.billTo.city.trim(),
          s.billTo.state.trim().toUpperCase(),
          s.billTo.postal_code.trim(),
        ),
        updatable: true,
      });
    }
  }
  return out;
}

/**
 * The customer's rows with the chosen fields replaced by the sign-up's values
 * on the Main Address row. Every other row and column is returned untouched,
 * so re-importing them changes only what Julie picked.
 */
export function applyCustomerUpdates(t: Table, s: SignupDetails, fields: CompareField[]): string[][] {
  const at = mainRowIndex(t);
  if (at < 0) throw new Error("Fishbowl has no address on this customer to update.");
  const rows = t.rows.map((r) => [...r]);
  const row = rows[at];
  const set = (col: string, v: string) => {
    const i = t.header.indexOf(col);
    if (i >= 0) row[i] = v;
  };
  const want = new Set(fields.filter((f) => UPDATABLE_FIELDS.includes(f)));
  if (want.has("buyer") && s.contactName?.trim()) set(buyerColumn(t, t.rows[at]), s.contactName.trim().toUpperCase());
  if (want.has("email") && s.email?.trim()) set("Email", s.email.trim().toUpperCase());
  if (want.has("phone") && s.phone?.trim()) set("Main", fishbowlPhone(s.phone));
  if (want.has("address") && s.billTo?.line1?.trim()) {
    set("Address", [s.billTo.line1, s.billTo.line2].map((x) => (x ?? "").trim()).filter(Boolean).join("\n"));
    set("City", s.billTo.city.trim().toUpperCase());
    set("State", s.billTo.state.trim().toUpperCase());
    set("Zip", s.billTo.postal_code.trim());
  }
  return rows;
}
