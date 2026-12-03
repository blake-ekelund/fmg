/**
 * Stripe invoice lines for a shipped wholesale order — taken from the
 * FISHBOWL sales order, not the storefront order.
 *
 * The SO is what Fishbowl (and so QuickBooks) invoices: ops adds the real
 * freight when the order is rated, and may adjust quantities or add a line.
 * The storefront row never sees those, so invoicing from it would bill the
 * buyer a different amount than the books say they owe. Taking the SO's lines
 * keeps the Stripe invoice equal to the Fishbowl invoice to the penny.
 *
 * Fishbowl SOITEMTYPE ids: 10 Sale, 11 Credit Return, 20 Misc Sale, 21 Misc
 * Credit, 30 Discount %, 31 Discount Amount, 40 Subtotal, 50 Assoc. Price,
 * 60 Shipping, 70 Tax, 80 Kit, 90 Note. Subtotal lines are a running total
 * (counting them would double the bill), kit headers carry $0 with the price on
 * their components, and notes carry no money — every other line with a
 * non-zero total goes on the invoice as-is, discounts as negative amounts.
 */

export type SoLine = {
  productNum: string | null;
  description: string | null;
  qtyOrdered: number | null;
  unitPrice: number | null;
  totalPrice: number | null;
  typeId: number | null;
};

export type InvoiceLine = { description: string; amountCents: number };

const SKIP_TYPES = new Set([40, 80, 90]);

export function invoiceLinesFromSo(lines: SoLine[]): InvoiceLine[] {
  const out: InvoiceLine[] = [];
  for (const l of lines) {
    if (SKIP_TYPES.has(Number(l.typeId))) continue;
    const cents = Math.round(Number(l.totalPrice ?? 0) * 100);
    if (!cents) continue;
    const desc = String(l.description ?? "")
      .replace(/\s*UPC\s*\d{11,14}\s*$/i, "")
      .trim();
    const qty = Number(l.qtyOrdered ?? 0);
    const part = String(l.productNum ?? "").trim();
    const type = Number(l.typeId);
    const label =
      type === 60
        ? "Shipping"
        : type === 70
          ? desc || "Tax"
          : [part && part !== desc ? part : null, desc || null].filter(Boolean).join(" — ");
    out.push({
      description: (type === 10 || type === 20) && qty > 1
        ? `${label} × ${qty} @ $${Number(l.unitPrice ?? 0).toFixed(2)}`
        : label || "Item",
      amountCents: cents,
    });
  }
  return out;
}

/** NET 30 from the ship date — but never a due date in the past (an order
 *  that shipped before invoicing was switched on gets a week to pay). */
export function invoiceDueDate(shippedAt: string, now = new Date()): Date {
  const due = new Date(new Date(shippedAt).getTime() + 30 * 86400_000);
  const floor = new Date(now.getTime() + 7 * 86400_000);
  return due < floor ? floor : due;
}
