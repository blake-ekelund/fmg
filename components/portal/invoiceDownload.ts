"use client";

import { portalGet } from "@/components/portal/api";
import { renderInvoiceBundleHtml, renderInvoiceHtml } from "@/lib/invoiceHtml";
import type { InvoiceModel } from "@/lib/invoice";

/**
 * Open a print-ready invoice for an order in a new window and trigger the
 * browser's Save-as-PDF. Shared by every place the portal offers an invoice
 * download (orders list, order drawer, customer detail).
 *
 * The blank window is opened synchronously inside the click (before the await)
 * so it counts as a user gesture and isn't popup-blocked; it's filled once the
 * agency-scoped invoice model returns.
 */
export function downloadInvoice(num: string) {
  const w = window.open("", "_blank");
  if (w) {
    w.document.write(
      "<p style='font:14px/1.5 Arial,sans-serif;padding:24px;color:#555'>Generating invoice…</p>",
    );
  }
  portalGet<{ invoice: InvoiceModel }>(
    `/api/portal/orders/invoice?num=${encodeURIComponent(num)}`,
  )
    .then(({ invoice }) => {
      if (!w) return;
      w.document.open();
      w.document.write(renderInvoiceHtml(invoice));
      w.document.close();
    })
    .catch((e) => {
      const msg = e instanceof Error ? e.message : "Something went wrong.";
      if (w) {
        w.document.body.innerHTML = `<p style='font:14px/1.5 Arial,sans-serif;padding:24px;color:#b91c1c'>Couldn't generate the invoice: ${msg}</p>`;
      }
    });
}

/** The most invoices one "Save together" will fetch. */
export const SAVE_TOGETHER_MAX = 60;

/**
 * Several invoices as one print-ready document: a summary page that lists and
 * totals them, then each invoice on its own page. Opens its window inside the
 * click, like downloadInvoice, and fills it once every invoice has arrived.
 * Resolves with an error message when it couldn't be made, else null.
 */
export async function downloadInvoicesTogether(orders: { num: string; total: number }[]): Promise<string | null> {
  const w = window.open("", "_blank");
  const say = (html: string) => {
    if (w) w.document.body.innerHTML = `<p style='font:14px/1.5 Arial,sans-serif;padding:24px;color:#555'>${html}</p>`;
  };
  if (!w) return "Your browser blocked the new window. Allow pop-ups for this site, then try again.";
  w.document.write("<body></body>");
  say(`Gathering ${orders.length} invoices…`);
  try {
    const invoices: InvoiceModel[] = new Array(orders.length);
    let next = 0;
    let done = 0;
    // A few at a time: quick, without flooding the server.
    const worker = async () => {
      while (next < orders.length) {
        const i = next++;
        const { invoice } = await portalGet<{ invoice: InvoiceModel }>(
          `/api/portal/orders/invoice?num=${encodeURIComponent(orders[i].num)}`,
        );
        invoices[i] = invoice;
        say(`Gathering invoices… ${++done} of ${orders.length}`);
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, orders.length) }, worker));
    w.document.open();
    w.document.write(renderInvoiceBundleHtml(invoices, orders.map((o) => o.total)));
    w.document.close();
    return null;
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Something went wrong.";
    w.document.body.innerHTML = `<p style='font:14px/1.5 Arial,sans-serif;padding:24px;color:#b91c1c'>Couldn't put the invoices together: ${msg} Close this window and try again.</p>`;
    return `Couldn't put the invoices together: ${msg}`;
  }
}
