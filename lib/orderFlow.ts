/**
 * Staff reference, shared by the chart, individual paths and manual work list.
 * A configured action describes a capability, never the status of a live job.
 * Keep the handoffs in sync with vercel.json and the order/settlement handlers.
 */
export const channels = {
  ni: { name: "Natural Inspirations", caption: "redek.io" },
  sassy: { name: "Sassy + Co", caption: "sassyandco.com" },
  faire: { name: "Faire", caption: "Wholesale" },
  markettime: { name: "MarketTime", caption: "Wholesale" },
  amazon: { name: "Amazon FBA", caption: "Fulfilled by Amazon" },
} as const;

export type Channel = keyof typeof channels;
export const paths = {
  d2c: "Website D2C",
  wholesale: "Website wholesale",
  faire: "Faire",
  markettime: "MarketTime",
  amazon: "Amazon FBA",
} as const;
export type Path = keyof typeof paths;
export const pathIds = Object.keys(paths) as Path[];
export const warehousePaths = ["d2c", "wholesale", "faire", "markettime"] as const;

export type Mode = "auto" | "manual" | "partner" | "configured";
type Task = {
  owner: "Operations" | "Accounting";
  when: string;
  action: string;
};
export type Step = {
  title: string;
  cue: string;
  detail: string;
  href?: string;
} & ({ mode: "manual"; task: Task } | { mode: Exclude<Mode, "manual">; task?: Task });

const orders = "/storefronts/purchases";
const amazonPayments = "/accounting/amazon-payments";
const steps = {
  checkout: {
    title: "D2C checkout", mode: "auto", cue: "Both sites · Stripe confirms payment",
    detail: "Both sites check stock and save the cart. Once Stripe confirms payment, the store assigns an order number, records tax and totals, and requests Fishbowl entry.",
    href: orders,
    task: { owner: "Operations", when: "Payment unclear", action: "Check the order in Stripe before releasing it. A checkout redirect alone cannot confirm payment." },
  },
  wholesale: {
    title: "Wholesale checkout", mode: "auto", cue: "Both sites · bill after shipping",
    detail: "Both sites take the order on account. Where enabled, Stripe saves a card without charging it. The wholesale order remains unpaid until collection. The final freight comes from Fishbowl.",
    href: "/storefronts/accounts",
    task: { owner: "Operations", when: "New shop or terms request", action: "Verify and link the Fishbowl customer or create and approve the account. Review Net 30 separately if requested after three orders." },
  },
  faire: {
    title: "Import Faire orders", mode: "auto", cue: "New or processing · 30 min",
    detail: "The portal imports eligible retailer orders, separates mapped testers and looks up the customer. The order arrives marked Paid. Confirm the actual payout in Faire Payouts.",
    href: orders + "?source=faire",
  },
  markettime: {
    title: "Import MarketTime", mode: "auto", cue: "Open or received · 30 min",
    detail: "The portal imports eligible orders from reps or retailers and skips unsent commission records. Card data or text supplies the terms. Unreadable terms default to Net 30 with a note. All imports receive the Paid flag regardless of collection.",
    href: orders + "?source=markettime",
    task: { owner: "Operations", when: "Before issue", action: "Compare the retailer PO and payment terms with the original order. Resolve any Net 30 fallback before invoicing." },
  },
  fba: {
    title: "Amazon ships", mode: "partner", cue: "Amazon collects and fulfills",
    detail: "Amazon takes the shopper’s payment and fulfills from Amazon inventory. There is no individual Point B shipment for an FBA purchase. Inventory replenishment is separate.",
  },
  checks: {
    title: "FMG Orders", mode: "auto", cue: "Match customer, check stock and look for duplicates",
    detail: "Website checkouts request entry directly. A 15-minute sweep checks the last seven days for eligible orders. D2C needs a configured booking customer, wholesale needs a linked account and marketplace orders need a customer match. Known shortages can block entry. Unavailable warehouse data can leave stock unverified.",
    href: orders,
    task: { owner: "Operations", when: "Needs Fishbowl", action: "Check the customer match, product codes, stock and any existing sales order. Resolve holds and review orders older than seven days. Verify before overriding a shortage." },
  },
  estimate: {
    title: "Create Fishbowl estimate", mode: "auto", cue: "Keep the source reference in Customer PO",
    detail: "Fishbowl assigns a separate sales order number. Website Customer PO starts with D2C- for retail or B2B- for wholesale and ends in -NI for Natural Inspirations or -SA for Sassy + Co. Examples include D2C-1042-NI and B2B-1042-SA. Faire uses its display ID with -FAIRE. MarketTime uses the retailer PO with -MKTTIME, falling back to its record ID.",
    href: orders,
  },
  issue: {
    title: "Review and issue", mode: "manual", cue: "Release the sales order in Fishbowl",
    detail: "An estimate alone does not send anything to the warehouse. Look for a previous manual entry before issuing. Cases become individual units and kits can expand into components.",
    task: { owner: "Operations", when: "Before shipment", action: "Verify customer, ship-to, dates, quantities, prices and terms. Issue the sales order in the Point B Solutions location group." },
    href: orders,
  },
  dispatch: {
    title: "LilyPad sends the order", mode: "auto", cue: "Fishbowl → Point B’s Synapse warehouse system",
    detail: "LilyPad polls for issued Point B orders during its operating window. The portal’s stock check and the warehouse handoff are separate. Check for acceptance before re-sending a missing order.",
    href: "/pointb-check",
    task: { owner: "Operations", when: "Warehouse order missing", action: "Confirm the order was issued and check the location, PO and Point B acceptance before sending it again." },
  },
  pack: {
    title: "Pick, pack and ship", mode: "partner", cue: "Point B hands cartons to the carrier",
    detail: "Point B handles fulfillment. LilyPad returns tracking and applicable wholesale freight to Fishbowl. A printed label can exist before shipment is final.",
    href: "/pointb-check",
  },
  finalize: {
    title: "Check the shipment", mode: "manual", cue: "Review freight and finalize in Fishbowl when needed",
    detail: "D2C orders should receive tracking only. Keep checkout shipping and review any additional charge. For wholesale orders, check Point B pick, pack and freight charges plus 25%. Finalization relieves inventory and queues the invoice for QuickBooks.",
    task: { owner: "Operations", when: "After dispatch", action: "Check shipped quantities, cartons and freight. Click Ship on an in-progress order that needs finalization. Check the ship date on orders already fulfilled." },
    href: "/pointb-check",
  },
  tracking: {
    title: "Sync tracking to FMG", mode: "auto", cue: "Fishbowl ship date + tracking number · 30 min",
    detail: "FMG saves the first matching shipped carton’s tracking number, carrier and ship date. Carrier delivery checks run hourly. Both website order types use storefront notifications where configured. Marketplace updates differ below.",
    href: orders,
    task: { owner: "Operations", when: "Tracking incomplete", action: "Check the ship date and all cartons on split shipments. Correct missing tracking and verify the customer or marketplace received it." },
  },
  report: {
    title: "Amazon settlement", mode: "partner", cue: "Multiple orders per period",
    detail: "Amazon groups product sales, shipping, fees, refunds, promotions and adjustments by settlement period. The net amount is the expected transfer. The portal checks daily for missing reports and creates a reminder.",
  },
  upload: {
    title: "Upload settlement", mode: "manual", cue: "Seller Central → FMG",
    detail: "A reminder can be automatic while the file still needs to be supplied. The portal reads the settlement file and compares it with synced Fishbowl orders.",
    task: { owner: "Accounting", when: "Each missing period", action: "Download the Flat File V2 settlement report from Seller Central and upload it to Amazon Payments. Compare the period, deposit and units." },
    href: amazonPayments,
  },
  book: {
    title: "Record Amazon sales", mode: "manual", cue: "One Fishbowl order per period",
    detail: "Use AMAZON - CUSTOMER and Amazon Warehouse. The date range goes in Customer PO. Merchandise sales determine the order total. The settlement’s net deposit is a separate amount.",
    task: { owner: "Operations", when: "After report review", action: "Match the period in Fishbowl. Create an estimate only if missing, verify SKU quantities and prices, then convert and complete it against Amazon inventory." },
    href: amazonPayments,
  },
  notify: {
    title: "Notify the shopper", mode: "configured", cue: "Tracking and delivery email",
    detail: "Sassy supports automatic shipment and delivery emails. NI displays tracking on the order page. Its corresponding email endpoints are unverified. Confirm email delivery separately from the shipment status.",
    task: { owner: "Operations", when: "Email unconfirmed", action: "Check each site’s delivery record, especially Natural Inspirations. Provide tracking directly if the customer still needs it." },
    href: orders,
  },
  bill: {
    title: "Bill wholesale", mode: "configured", cue: "Saved card or Net 30 · daily",
    detail: "With billing enabled, the daily job invoices from final Fishbowl lines including freight. Eligible card orders are charged after shipment, subject to the configured start date. Approved Net 30 buyers get a Stripe invoice due 30 days from shipment, with a minimum seven-day payment window. The job checks for payment before attempting the saved card for an open, due invoice.",
    task: { owner: "Accounting", when: "Billing off or payment open", action: "Verify the final invoice, live billing settings and any earlier payment. Resolve missing cards, unreadable orders and failed charges before attempting collection." },
    href: "/accounting/stripe-payouts",
  },
  confirmFaire: {
    title: "Confirm on Faire", mode: "configured", cue: "Send carrier and tracking",
    detail: "When shipment sync is on, FMG sends the shipment to Faire. Check the carrier scan and the selected Faire payout schedule. The FAIRE NET 30 label in Fishbowl alone does not establish the payout date.",
    task: { owner: "Operations", when: "Sync off or unsuccessful", action: "Check the shipment on Faire. Enter missing carrier and tracking information there and verify the carrier scan." },
    href: orders + "?source=faire",
  },
  confirmMT: {
    title: "Update MarketTime", mode: "manual", cue: "Tracking stays in FMG",
    detail: "The portal records tracking locally. It does not send a shipment update back to MarketTime.",
    task: { owner: "Operations", when: "After shipment", action: "Check shipment status in MarketTime and record the shipment and tracking there as needed." },
    href: orders + "?source=markettime",
  },
  stripe: {
    title: "Match Stripe payouts", mode: "manual", cue: "Both sites · D2C and wholesale",
    detail: "Stripe Payouts groups charges, fees, refunds and other adjustments by deposit. The same Stripe account serves both stores. Payment can precede the invoice or the shipment.",
    task: { owner: "Accounting", when: "Each Stripe payout", action: "Match each payment to the store order and Fishbowl invoice. Investigate unmatched transactions and check fees, refunds and adjustments." },
    href: "/accounting/stripe-payouts",
  },
  faireCash: {
    title: "Apply Faire payouts", mode: "manual", cue: "Payouts refresh hourly",
    detail: "Faire handles retailer collection. Use Faire Payouts for the payment breakdown. The portal’s deposit sheet supports manual entry in QuickBooks.",
    task: { owner: "Accounting", when: "Each Faire payout", action: "Create the deposit sheet. Apply payments to invoices through Undeposited Funds, then account for fees, subsidies and freight differences." },
    href: "/accounting/faire-payouts",
  },
  mtCash: {
    title: "Verify collection", mode: "manual", cue: "MarketTime · card or invoice",
    detail: "The MarketTime import does not charge a card. An attached card, authorization or imported Paid flag cannot establish collection. Portal A/R reflects the last uploaded QuickBooks aging report.",
    task: { owner: "Accounting", when: "Each MarketTime order", action: "Check for a captured payment before charging. For invoice terms, verify the due date and apply the remittance to the correct invoice." },
    href: "/accounting/ar",
  },
  amazonCash: {
    title: "Check net payout", mode: "manual", cue: "Sales less adjustments",
    detail: "Check the expected net transfer against the settlement. Fees and refunds explain why gross merchandise sales and the bank deposit differ.",
    task: { owner: "Accounting", when: "Each Amazon settlement", action: "Check shipping, fees, advertising, promotions, refunds and other adjustments against the report. Check prior postings before recording differences." },
    href: amazonPayments,
  },
  bank: {
    title: "Reconcile QuickBooks and the bank", mode: "manual", cue: "Every channel · confirm the posted deposit and invoice balance",
    detail: "The order, shipment, customer payment and bank receipt are separate records. Account for timing differences. Use live QuickBooks and the posted bank credit to confirm completion.",
    task: { owner: "Accounting", when: "Every deposit", action: "Match the net bank credit, clear the corresponding balances once and investigate differences. Mark entries complete only after checking the books." },
  },
} satisfies Record<string, Step>;

export type StepId = keyof typeof steps;
export const flowSteps: Record<StepId, Step> = steps;
export const intake = { d2c: "checkout", wholesale: "wholesale", faire: "faire", markettime: "markettime", amazon: "fba" } as const;
export const warehouse: StepId[] = ["checks", "estimate", "issue", "dispatch", "pack", "finalize", "tracking"];
export const amazon: StepId[] = ["report", "upload", "book"];
export const followUp = { d2c: "notify", wholesale: "bill", faire: "confirmFaire", markettime: "confirmMT" } as const;
export const collection = { d2c: "stripe", wholesale: "stripe", faire: "faireCash", markettime: "mtCash", amazon: "amazonCash" } as const;

export function flowFor(path: Path): StepId[] {
  const middle = path === "amazon" ? amazon : [...warehouse, followUp[path]];
  return [intake[path], ...middle, collection[path], "bank"];
}

export function appliesTo(step: StepId) {
  return pathIds.filter((p) => flowFor(p).includes(step));
}

export function manualSteps(path: Path | "all"): StepId[] {
  const ids = path === "all" ? Object.keys(steps) as StepId[] : flowFor(path);
  return ids.filter((id) => flowSteps[id].task);
}
