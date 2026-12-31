// Public descriptions only. Never put credentials, account IDs or live status in Brain.
export const businessUses = {
  sales: "Sales channels",
  shipping: "Inventory & shipping",
  accounting: "Payments & accounting",
  marketing: "Marketing & content",
  team: "Team tools",
} as const;
export type BusinessUse = keyof typeof businessUses;
type Service = {
  key: string;
  name: string;
  uses: readonly BusinessUse[];
  summary: string;
  check: string;
  search: string;
  match: RegExp;
  paths?: readonly string[];
  controls: readonly (readonly [label: string, href: string, restriction?: "owner"])[];
};

const orders = ["Orders", "/storefronts/purchases"] as const;
const products = ["Products", "/products"] as const;
const listings = ["Compare listings", "/products/marketplaces"] as const;
const inventory = ["Inventory", "/inventory"] as const;
const studio = ["Studio", "/studio"] as const;
export const services = [
  {
    key: "markettime", name: "MarketTime", uses: ["sales", "shipping"],
    summary: "Bring in wholesale orders from reps and keep item availability up to date.",
    check: "Match the retailer and purchase order number before counting an order. Check case packs against individual units. Verify the latest stock update before promising availability to a rep.",
    search: "market time sales reps B2B catalog stock", match: /\bmarket\s*time\b/i,
    controls: [["MarketTime orders", "/storefronts/purchases?source=markettime"], listings, inventory],
  },
  {
    key: "faire", name: "Faire", uses: ["sales", "shipping", "accounting"],
    summary: "Review wholesale orders, marketplace stock and Faire payouts.",
    check: "Match the Faire order number and retailer to FMG. Separate the order total from fees, refunds and the net payout. Check for an existing import before recommending a new entry.",
    search: "retailer B2B deposits fees inventory", match: /\bfaire\b/i,
    paths: ["/accounting/faire-payouts"], controls: [["Faire orders", "/storefronts/purchases?source=faire"], listings, ["Faire payouts", "/accounting/faire-payouts"]],
  },
  {
    key: "amazon", name: "Amazon", uses: ["sales", "accounting"],
    summary: "Check marketplace listings and reconcile Amazon settlement reports.",
    check: "Match the seller SKU to the FMG item and check the marketplace. Keep listing access separate from uploaded settlement reports. Use the settlement period and account for fees and returns before comparing the deposit.",
    search: "seller central SP-API payments statements", match: /\b(?:amazon|seller central|sp-api)\b/i,
    paths: ["/accounting/amazon-payments"],
    controls: [products, ["Amazon payments", "/accounting/amazon-payments"], ["Security plan", "/settings?section=security", "owner"]],
  },
  {
    key: "shopify", name: "Shopify", uses: ["sales", "marketing"],
    summary: "Look up collections and discounts for the linked Shopify store.",
    check: "Confirm the store, collection and customer audience first. Check discount dates and restrictions in the source store. Keep Shopify promotions separate from FMG storefront promotions.",
    search: "shop collections coupons ecommerce", match: /\bshopify\b/i,
    controls: [["Storefront discounts", "/storefronts/discounts"], ["Email templates", "/templates"]],
  },
  {
    key: "fishbowl", name: "Fishbowl", uses: ["shipping", "sales", "accounting"],
    summary: "Review sales orders, inventory snapshots and accounting mappings.",
    check: "Check the date of the last successful import. Separate estimates from sales orders. For stock questions, compare the same SKU and location with Point B before explaining a difference or promising a ship date.",
    search: "fish bowl ERP stock imports sync estimates", match: /\bfish\s*bowl\b/i,
    paths: ["/accounting/quickbooks-connection", "/accounting/inventory-journal"],
    controls: [["Fishbowl sync", "/integrations#fishbowl"], inventory, ["Sales", "/sales"]],
  },
  {
    key: "point-b", name: "Synapse / Point B", uses: ["shipping", "accounting"],
    summary: "Check warehouse stock, order fulfillment and handling fees at Point B.",
    check: "Compare available stock and physical stock separately. Verify the SKU, warehouse and snapshot date. Match each shipment to the original order and check fees independently before flagging a discrepancy.",
    search: "pint b pointb warehouse 3PL WMS pick pack freight", match: /\b(?:synapse|p(?:oi|i)nt[ -]?b)\b/i,
    paths: ["/pointb-check", "/pointb-relationships"],
    controls: [["Order check", "/pointb-check"], ["Relationships", "/pointb-relationships"], inventory],
  },
  {
    key: "tracking", name: "Carrier tracking", uses: ["shipping"],
    summary: "Follow packages with UPS, FedEx and USPS using available tracking providers.",
    check: "Use each package’s tracking number and the latest carrier scan. A printed label alone does not confirm pickup. Mark delivery dates as estimates until delivery is confirmed.",
    search: "EasyPost parcel delivery shipping", match: /\b(?:easypost|ups tracking|usps|fedex|tracking (?:number|status)|track (?:a |my |the )?(?:package|shipment)|carrier tracking)\b/i,
    controls: [orders],
  },
  {
    key: "stripe", name: "Stripe", uses: ["accounting", "sales"],
    summary: "Match customer payments, refunds and fees to bank deposits.",
    check: "Match the payout to its transactions and FMG order numbers. Show gross payments, refunds and fees separately from the net deposit. Confirm the payout date and currency before reconciling.",
    search: "payouts charges credit cards", match: /\bstripe\b/i,
    paths: ["/accounting/stripe-payouts"], controls: [["Stripe payouts", "/accounting/stripe-payouts"], orders],
  },
  {
    key: "quickbooks-online", name: "QuickBooks Online", uses: ["accounting"],
    summary: "Plan the transition to Online and prepare journal entries for review.",
    check: "Check the transition checklist and confirm the accounting period and account names. Treat prepared entries as proposals. Only report a posting when the books confirm it. FMG’s transition page does not post entries.",
    search: "QBO migration ledger inventory COGS", match: /\b(?:qbo|quick\s*books(?!\s+desktop))\b/i,
    paths: ["/accounting/qbo-transition", "/accounting/inventory-journal"],
    controls: [["Transition checklist", "/accounting/qbo-transition"], ["Inventory journal", "/accounting/inventory-journal"], ["Chart of accounts", "/accounting/chart-of-accounts"]],
  },
  {
    key: "quickbooks-desktop", name: "QuickBooks Desktop", uses: ["accounting"],
    summary: "See which Desktop accounts Fishbowl uses and review past postings.",
    check: "Confirm which edition and time period the team is asking about. Verify the Fishbowl mapping and posting history before explaining an entry. Desktop mappings may differ from the proposed Online chart.",
    search: "QBD journal ledger fishbowl", match: /\b(?:qbd|quick\s*books(?!\s+online))\b/i,
    paths: ["/accounting/quickbooks-connection"], controls: [["Fishbowl mappings", "/accounting/quickbooks-connection"], ["Chart of accounts", "/accounting/chart-of-accounts"]],
  },
  {
    key: "meta", name: "Facebook & Instagram", uses: ["marketing"],
    summary: "Check Meta accounts and prepare social posts for each brand.",
    check: "Confirm the brand, page, channel and time zone. Build drafts in Studio. Verify account access on the Social page and check approval before scheduling or publishing anything.",
    search: "meta social media reels", match: /\b(?:facebook|instagram|meta (?:page|account|business|connection)|social (?:media |post )?publishing)\b/i,
    paths: ["/marketing/social"], controls: [["Social accounts", "/marketing/social"], studio],
  },
  {
    key: "higgsfield", name: "Higgsfield", uses: ["marketing"],
    summary: "Create AI product images using the team or your personal account.",
    check: "Check the brand, product, existing photography and chosen account first. Follow the brand artwork guide. Confirm the product label and packaging match the reference before suggesting an image for use.",
    search: "photography generation credits", match: /\bhiggsfield\b/i,
    paths: ["/marketing/ai-images"], controls: [["AI images", "/marketing/ai-images"], studio],
  },
  {
    key: "unsplash", name: "Unsplash", uses: ["marketing"],
    summary: "Find stock photography for backgrounds and supporting visuals.",
    check: "Use accurate FMG photographs for products. Check the source, usage terms and attribution before using stock imagery. Keep the photographer and source link with the asset.",
    search: "photos image library", match: /\b(?:unsplash|stock photo(?:s|graphy)?)\b/i,
    controls: [["Photography", "/marketing/photography"], studio, ["Marketing assets", "/marketing/assets"]],
  },
  {
    key: "resend", name: "Resend", uses: ["marketing"],
    summary: "Send marketing emails and monitor delivery, bounces and complaints.",
    check: "Confirm sender, brand, audience and consent. Check suppressions and delivery history. Keep tests separate from campaigns. A draft or a successful test does not authorize a campaign send.",
    search: "newsletter email deliverability automations", match: /\b(?:resend (?:api|account|integration|domain|status|settings|configured|connected)|email deliverability|bounce rate|sending domain)\b|\b(?:using|via|in|check|with|about) resend\b|^resend\??$/i,
    paths: ["/email/deliverability"], controls: [["Deliverability", "/email/deliverability"], ["Automations", "/automations"], studio],
  },
  {
    key: "outlook", name: "Microsoft Outlook", uses: ["team"],
    summary: "Use your own Microsoft mailbox for individual conversations.",
    check: "Check the signed-in mailbox, recipients, thread and attachments. Keep personal email separate from marketing campaigns. Draft the reply for review and confirm before sending.",
    search: "office 365 inbox mail", match: /\b(?:outlook|microsoft (?:mail|365|graph)|my (?:mailbox|inbox))\b/i,
    controls: [["Email connection", "/settings?section=email-connection"]],
  },
  {
    key: "slack", name: "Slack", uses: ["team"],
    summary: "Work with Sage in Slack and check the team’s setup.",
    check: "Confirm the workspace, channel and intended recipients. Keep private details out of shared channels. Prepare a draft and ask before posting a message.",
    search: "channel messages assistant", match: /\bslack\b/i,
    controls: [["Slack setup", "/integrations#slack"]],
  },
  {
    key: "anthropic", name: "Sage / Anthropic", uses: ["team"],
    summary: "Review how Sage uses Claude, including team rules and usage.",
    check: "Use the team’s approved guidance and the current user’s permissions. Check the usage report for the requested period. Never infer provider availability or spending from a configured account alone.",
    search: "AI chat Claude costs", match: /\b(?:anthropic|claude|sage (?:usage|costs?|setup|rules))\b/i,
    paths: ["/sage-usage", "/sage-rules"], controls: [["Sage usage", "/sage-usage"], ["Sage rules", "/sage-rules"], ["Chat", "/chat"]],
  },
] as const satisfies readonly Service[];

export type ServiceKey = (typeof services)[number]["key"];
export type ServiceStatus = {
  state: "Configured" | "Partial setup" | "Setup needed" | "Needs review" | "Unavailable" | "Owner only" | "Transition plan" | "Via Fishbowl" | "Connected" | "Disconnected";
  detail: string;
};
export type StatusReport = { checkedAt: string; services: Record<ServiceKey, ServiceStatus> };

export function integrationTopicsFor(history: { role: string; content: string }[], pathname: string) {
  const route = pathname.split(/[?#]/)[0];
  const messages = history.filter(m => m.role === "user").slice(-2).reverse();
  const match = (text: string) => services.filter(s => s.match.test(text.trim()));
  let selected = match(messages[0]?.content ?? "");
  if (!selected.length && /^(?:yes|ok|what about|and|that|it|how about|show me|check again|go ahead)\b/i.test(messages[0]?.content.trim() ?? "")) {
    selected = match(messages[1]?.content ?? "");
  }
  if (!selected.length) selected = services.filter(s => "paths" in s && s.paths.some(path => path === route));
  return selected.map(s => "integration-" + s.key);
}
