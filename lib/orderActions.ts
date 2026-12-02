/**
 * Archive and cancel for Storefront orders (Faire, MarketTime, NI and Sassy).
 * Pure: the API turns these into writes, the pages show the reminders.
 *
 * Neither reaches outside FMG. The app is a courier between the marketplaces
 * and Fishbowl (see the orders agent model), so cancelling here stops FMG from
 * doing anything more with the order; Fishbowl, the marketplace and the money
 * are each still done where they live, and `cancelReminders` says which.
 */

export type OrderAction = "archive" | "unarchive" | "cancel" | "uncancel";
export const ORDER_ACTIONS: OrderAction[] = ["archive", "unarchive", "cancel", "uncancel"];

type OrderLike = {
  status?: string | null;
  source?: string | null;
  channel?: string | null;
  payment_status?: string | null;
  fishbowl_entered_at?: string | null;
  fishbowl_estimate_num?: string | number | null;
  tracking_code?: string | null;
};

const MARKET: Record<string, string> = { faire: "Faire", markettime: "MarketTime" };

/** The columns an action writes. `who` = the person's email. */
export function actionPatch(
  action: OrderAction,
  order: OrderLike,
  who: string,
  reason?: string | null,
  now = new Date().toISOString(),
): Record<string, unknown> {
  switch (action) {
    case "archive":
      return { archived_at: now, archived_by: who };
    case "unarchive":
      return { archived_at: null, archived_by: null };
    case "cancel":
      return {
        status: "cancelled",
        cancelled_at: now,
        cancelled_by: who,
        cancel_reason: reason?.trim().slice(0, 500) || null,
      };
    case "uncancel":
      return {
        // Back to where it was: shipped if it carries tracking, else new.
        status: order.tracking_code ? "shipped" : "new",
        cancelled_at: null,
        cancelled_by: null,
        cancel_reason: null,
      };
  }
}

/** Why an action can't be done to this order, or null. */
export function actionProblem(action: OrderAction, order: OrderLike): string | null {
  const cancelled = order.status === "cancelled";
  if (action === "cancel" && cancelled) return "It's already cancelled.";
  if (action === "uncancel" && !cancelled) return "It isn't cancelled.";
  return null;
}

/** The same for several orders, one line per kind of thing to do. */
export function cancelRemindersFor(orders: OrderLike[]): string[] {
  if (orders.length === 1) return cancelReminders(orders[0]);
  const out: string[] = [];
  const n = (f: (o: OrderLike) => boolean) => orders.filter(f).length;
  const shipped = n((o) => !!o.tracking_code);
  if (shipped) out.push(`${shipped} already shipped. Cancelling here doesn't stop the parcels.`);
  const sos = orders.filter((o) => o.fishbowl_entered_at).map((o) => o.fishbowl_estimate_num);
  if (sos.length) {
    const named = sos.filter(Boolean).map((s) => `SO ${s}`);
    const rest = sos.length - named.length;
    out.push(`Void in Fishbowl: ${[...named, ...(rest ? [`${rest} more`] : [])].join(", ")}. FMG can't change orders there.`);
  }
  for (const [key, name] of Object.entries(MARKET)) {
    const c = n((o) => o.source === key);
    if (c) out.push(`Cancel ${c === 1 ? "1 order" : `${c} orders`} on ${name} as well.`);
  }
  const refunds = n((o) => !MARKET[o.source ?? ""] && o.channel === "d2c" && o.payment_status === "paid");
  if (refunds) out.push(`Refund ${refunds === 1 ? "the customer who paid" : `the ${refunds} customers who paid`}. Cancelling doesn't refund them.`);
  return out;
}

/** What cancelling here doesn't do, said as what to do instead. */
export function cancelReminders(order: OrderLike): string[] {
  const out: string[] = [];
  if (order.tracking_code) out.push("It has already shipped. Cancelling here doesn't stop the parcel.");
  if (order.fishbowl_entered_at) {
    out.push(
      order.fishbowl_estimate_num
        ? `Void SO ${order.fishbowl_estimate_num} in Fishbowl. FMG can't change orders there.`
        : "Void it in Fishbowl too. FMG can't change orders there.",
    );
  }
  const market = MARKET[order.source ?? ""];
  if (market) out.push(`Cancel it on ${market} as well. This only stops it in FMG.`);
  else if (order.channel === "d2c" && order.payment_status === "paid") {
    out.push("Refund the customer if they paid. Cancelling doesn't refund them.");
  }
  return out;
}
