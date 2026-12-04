/**
 * The checks behind proving "yes, that's us" (lib/wholesaleProof.ts) that need
 * no database: how an email is masked, and what counts as naming one of a
 * customer's orders. Kept apart so they can be unit-tested.
 */

/** "julie@blushhanger.com" → "j••••@b••••••••••.com": enough to recognise
 *  your own address, not enough to learn someone else's. */
export function maskEmail(email: string): string | null {
  const m = /^([^@\s]+)@([^@\s]+)\.([a-z0-9-]{2,})$/i.exec(email.trim());
  if (!m) return null;
  const dots = (s: string) => s[0] + "•".repeat(Math.max(2, Math.min(s.length - 1, 8)));
  return `${dots(m[1])}@${dots(m[2])}.${m[3]}`.toLowerCase();
}

/**
 * The address to send a code to, from Fishbowl's email field. One customer in
 * five has several packed into it ("A@X.COM>;<AP@X.COM", "a@x.com; b@x.com"):
 * the first is the main contact, so that's the one.
 */
export function firstEmail(field: string | null | undefined): string | null {
  const m = /[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/i.exec(String(field ?? ""));
  return m ? m[0].toLowerCase() : null;
}

/** Every address in an email field, lower-cased — to ask "is THIS address one
 *  of them?" exactly, never by a partial match. */
export function allEmails(field: string | null | undefined): string[] {
  return (String(field ?? "").match(/[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/gi) ?? []).map((e) =>
    e.toLowerCase(),
  );
}

/** Letters and digits only, upper-cased, with a leading "SO" / "INV" / "PO" /
 *  "ORDER" label and leading zeros dropped: "SO# 0045-123" → "45123". */
export function normalizeOrderRef(s: string | null | undefined): string {
  return String(s ?? "")
    .toUpperCase()
    .replace(/^\s*(SALES\s*ORDER|ORDER|INVOICE|INV|SO|PO)\b[\s#:.-]*/, "")
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^0+(?=.)/, "");
}

/**
 * Does what the buyer typed name one of this customer's orders? An order /
 * invoice number matches exactly. A PO matches only when it's a real
 * reference — at least four digits — because POs on file are full of "PHONE",
 * "EMAIL", "1", a first name: things a stranger would guess.
 */
export function matchesAnOrder(
  typed: string,
  orders: Array<{ num?: string | null; customerpo?: string | null }>,
): boolean {
  const t = normalizeOrderRef(typed);
  if (t.length < 3) return false;
  for (const o of orders) {
    if (normalizeOrderRef(o.num) === t) return true;
    const po = normalizeOrderRef(o.customerpo);
    if (po === t && (po.match(/\d/g) ?? []).length >= 4) return true;
  }
  return false;
}

/**
 * Do these orders belong to many different people? A customer is shared (retail
 * web orders, a parking customer) when its orders carry four or more different
 * bill-to names AND four or more different emails AND no one name is on at
 * least half of them. Its history is other people's, so no account may be
 * linked to it.
 *
 * The "no one name" part is what keeps real accounts out: a grocery chain or a
 * shop that's been typed four ways over the years still has one name on nearly
 * every order (HEB 396 of 400, Little Egg Harbor Soap 78 of 95), where the web
 * order customers have thousands of names at two or three orders each.
 */
export function looksShared(orders: Array<{ email?: string | null; billtoname?: string | null }>): boolean {
  const emails = new Set<string>();
  const names = new Map<string, number>();
  let named = 0;
  for (const o of orders) {
    const e = firstEmail(o.email);
    if (e) emails.add(e);
    const n = String(o.billtoname ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!n) continue;
    named++;
    names.set(n, (names.get(n) ?? 0) + 1);
  }
  if (emails.size < 4 || names.size < 4) return false;
  return Math.max(...names.values()) * 2 < named;
}
