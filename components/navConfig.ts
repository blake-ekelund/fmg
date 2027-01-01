import {
  LayoutDashboard,
  FolderKanban,
  Brain,
  MessagesSquare,
  PenTool,
  TrendingUp,
  Boxes,
  ShoppingCart,
  Users,
  Megaphone,
  KanbanSquare,
  PackageSearch,
  ImageIcon,
  Zap,
  Mail,
  UserCheck,
  Globe,
  TicketPercent,
  Gift,
  Activity,
  Receipt,
  Contact,
  BookOpen,
  Eye,
  Layers,
  LayoutTemplate,
  MailX,
  Route,
  ArrowLeftRight,
  Network,
  Share2,
  Newspaper,
  Star,
  PanelsTopLeft,
  Calculator,
  Landmark,
  HandCoins,
  Warehouse,
  Link2,
  CalendarCheck,
  ListTree,
  Sparkles,
  History,
  Lightbulb,
  PackagePlus,
  MapPin,
  ScrollText,
  Workflow,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { UserRole } from "./UserContext";

/* ---------------------------
   Types
--------------------------- */
export type NavSection = {
  label: string;
  icon?: LucideIcon;
  items: NavItem[];
};

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** If set, only these roles can see this item. If omitted, visible to all. */
  roles?: UserRole[];
};

/** Roles that can see everything */
const FULL_ACCESS: UserRole[] = ["owner", "admin", "user"];
const WORKSPACE_ROLES: UserRole[] = [...FULL_ACCESS, "sales", "marketing", "operations"];

/* ---------------------------
   Navigation Structure

   Sections group by *what the page is about*, not by which team owns it.
   Labels are unique across the whole tree — if two pages would read the
   same at a glance (e.g. the wholesale customer list vs. wholesale signup
   applications), the label says which one it is.
--------------------------- */
export const navSections: readonly NavSection[] = [
  {
    label: "",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        roles: [...FULL_ACCESS, "marketing", "operations"],
      },
      {
        label: "Tasks",
        href: "/task-list",
        icon: KanbanSquare,
        roles: WORKSPACE_ROLES,
      },
      {
        label: "Chat",
        href: "/chat",
        icon: MessagesSquare,
        roles: WORKSPACE_ROLES,
      },
      {
        label: "Studio",
        href: "/studio",
        icon: PenTool,
        roles: ["owner", "admin", "marketing"],
      },
      {
        label: "Project",
        href: "/projects",
        icon: FolderKanban,
        roles: WORKSPACE_ROLES,
      },
      {
        label: "Brain",
        href: "/brain",
        icon: Brain,
        roles: WORKSPACE_ROLES,
      },
      // Key Dates (/key-dates) is NOT in the sidebar: Blake took it out on
      // 2026-12-05. It is a repository of the yearly deadlines that feeds the
      // Task List and informs Sage, not a page people work from. It still
      // opens by link (dashboard card, a task's link). See EXTRA_ALLOWED below.
      // Reports (/reports, custom dashboards built with Sage) is NOT in the
      // sidebar: Blake hid it on 2026-12-05 as premature. The page still works
      // for anyone holding a link. See EXTRA_ALLOWED below.
    ],
  },
  {
    label: "Customers",
    icon: Users,
    items: [
      // One page: Wholesale or D2C is a switch on it (?channel=d2c).
      {
        label: "Customers",
        href: "/customers",
        icon: Users,
        roles: [...FULL_ACCESS, "sales"],
      },
    ],
  },
  {
    label: "Catalog",
    icon: PackageSearch,
    items: [
      {
        label: "Products",
        href: "/products",
        icon: PackageSearch,
        roles: [...FULL_ACCESS, "operations"],
      },
      {
        // Predetermined groupings of products that save a percentage together
        // (retail only), gift sets included. Table: storefront_bundles.
        // The page stays under /storefronts/ so existing links keep working.
        label: "Bundles",
        href: "/storefronts/bundles",
        icon: Gift,
        roles: [...FULL_ACCESS, "sales", "marketing", "operations"],
      },
      {
        label: "Inventory",
        href: "/inventory",
        icon: Boxes,
        roles: [...FULL_ACCESS, "operations"],
      },
      {
        label: "Purchasing",
        href: "/inventory/purchasing",
        icon: ShoppingCart,
        roles: [...FULL_ACCESS],
      },
    ],
  },
  {
    label: "Sales",
    icon: TrendingUp,
    items: [
      {
        label: "Sales Analysis",
        href: "/sales",
        icon: TrendingUp,
        roles: [...FULL_ACCESS, "sales"],
      },
      {
        // Type a SKU and a zip, city or state: the wholesale stores there that
        // bought it (lib/storeFinder.ts). No money on the page, so customer
        // care can use it to tell a shopper where to buy.
        label: "Store Finder",
        href: "/sales/stores",
        icon: MapPin,
        roles: [...FULL_ACCESS, "sales", "operations"],
      },
    ],
  },
  {
    // Admin panel for the Sassy + Natural Inspirations storefronts
    // (sassyandco.com / naturalinspirations.com).
    label: "Storefronts",
    icon: Globe,
    items: [
      {
        // Orders (holiday prebooks are rows here, Source = Holiday prebook),
        // Abandoned carts and Archived, one page. The old
        // /storefronts/prebookings path redirects here. Open to marketing
        // since 2026-12-02 (Blake), so they can see prebooks come in.
        label: "Orders",
        href: "/storefronts/purchases",
        icon: Receipt,
        roles: WORKSPACE_ROLES,
      },
      {
        label: "Order Flow",
        href: "/storefronts/order-flow",
        icon: Workflow,
        roles: WORKSPACE_ROLES,
      },
      // Customer Service (storefront chats) is NOT in the sidebar: it is its
      // own page at /customer-service, opened from the headphones icon in the
      // top bar (SupportInboxButton). See EXTRA_ALLOWED below.
      {
        label: "Discounts",
        href: "/storefronts/discounts",
        icon: TicketPercent,
        roles: [...FULL_ACCESS, "sales", "marketing", "operations"],
      },
      {
        // One page, two views: product reviews from the storefront /review
        // pages (moderated before anything shows) and store feedback from the
        // in-cart survey (?view=store — testimonials live there). The old
        // /storefronts/feedback path redirects here.
        label: "Reviews & Feedback",
        href: "/storefronts/reviews",
        icon: Star,
        roles: [...FULL_ACCESS, "sales", "marketing", "operations"],
      },
      {
        // Every storefront account — D2C and wholesale — with rep assignment
        // and wholesale approval. Distinct from the Customers section.
        label: "Accounts",
        href: "/storefronts/accounts",
        icon: UserCheck,
        roles: [...FULL_ACCESS, "sales", "operations"],
      },
      {
        label: "Analytics",
        href: "/storefronts/analytics",
        icon: Activity,
        roles: [...FULL_ACCESS, "sales", "marketing", "operations"],
      },
    ],
  },
  {
    label: "Email",
    icon: Mail,
    items: [
      {
        /* One unified library: plain-text, uploaded-HTML, and the block-based
           builder all live in `email_templates` (source = text|html|blocks) and
           are created/edited on this one page. This replaced the old split
           between a plain-text "Email Templates" page and a "Designed Templates"
           page (two tables, two send paths); /email-templates now redirects
           here. */
        label: "Email Templates",
        href: "/templates",
        icon: LayoutTemplate,
        roles: [...FULL_ACCESS, "sales", "marketing"],
      },
      {
        label: "Automations",
        href: "/automations",
        icon: Zap,
        roles: ["owner", "admin", "marketing"],
      },
      {
        /* Combined results: one-off campaign blasts (email_send_jobs) and
           automation cohort batches, one chronological table. */
        label: "Campaign Results",
        href: "/automations/cohorts",
        icon: Layers,
        roles: ["owner", "admin", "marketing"],
      },
      {
        /* Suppression analytics over email_unsubscribes: who opted out, who
           bounced (fed by the Resend webhook), who complained, and why —
           plus the bounced-customer list resolved back to real accounts. */
        label: "Deliverability",
        href: "/email/deliverability",
        icon: MailX,
        roles: ["owner", "admin", "marketing"],
      },
      /* "Workflows" used to sit here, but it was a design prototype: its flow
         definitions were a hardcoded array held in component state, so edits
         vanished on refresh and nothing it described was ever sent. Sitting in
         the Email section next to the real thing, it read as a second, live
         sequence builder. Automations is the engine; its editor now carries
         the step model Workflows was mocking up. The route still resolves for
         anyone holding a link — see EXTRA_ALLOWED below. */
    ],
  },
  {
    label: "Marketing",
    icon: Megaphone,
    items: [
      {
        // The month's marketing plan (emails, blog, social, website), drafted
        // with Sage and approved by an owner/admin. Also a dashboard card.
        label: "Monthly Plan",
        href: "/marketing/plan",
        icon: CalendarCheck,
        roles: [...FULL_ACCESS, "marketing"],
      },
      {
        label: "Social Media",
        href: "/marketing/social",
        icon: Share2,
        roles: [...FULL_ACCESS, "marketing"],
      },
      {
        label: "Blog Posts",
        href: "/marketing/blog",
        icon: Newspaper,
        roles: [...FULL_ACCESS, "marketing"],
      },
      {
        // Block editor for storefront page content (all Sassy + NI pages).
        // Drafts autosave; Publish puts them live (stores read
        // storefront_site_pages). See lib/site/pageBlocks.ts. The route stays
        // under /storefronts/ so existing links keep working.
        label: "Website",
        href: "/storefronts/website",
        icon: PanelsTopLeft,
        roles: [...FULL_ACCESS, "marketing"],
      },
      {
        /* Browse the public `email-assets` bucket — the brand photos, logos, and
           graphics used across templates — with metadata editing, delete, and a
           per-image "safe for 3rd party" flag that surfaces it on the rep-group
           portal. Same bucket the block editor's media-library modal reads. */
        label: "Image Library",
        href: "/marketing/assets",
        icon: ImageIcon,
        roles: [...FULL_ACCESS, "sales", "marketing", "operations"],
      },
      {
        label: "AI Images",
        href: "/marketing/ai-images",
        icon: Sparkles,
        roles: ["owner", "admin", "marketing"],
      },
    ],
  },
  {
    label: "Team",
    icon: Contact,
    items: [
      {
        label: "Rep Directory",
        href: "/sales-team",
        icon: Contact,
        roles: [...FULL_ACCESS, "sales"],
      },
      {
        label: "Sales Hub",
        href: "/sales-hub",
        icon: BookOpen,
        roles: [...FULL_ACCESS, "sales"],
      },
      {
        // Read-only look at the external rep portal, scoped to a chosen rep.
        // Admin-only: it renders another user's view of the data.
        label: "Rep Portal Preview",
        href: "/sales-team/portal-preview",
        icon: Eye,
        roles: ["owner", "admin"],
      },
    ],
  },
  {
    // Bookkeeping helpers: turn a marketplace's payout report into the journal
    // entry the books take. Parsed in the browser; nothing is stored.
    label: "Accounting",
    icon: Calculator,
    items: [
      {
        // What each customer owes, by age, from QuickBooks' A/R Aging Summary; feeds the rep portal.
        label: "A/R",
        href: "/accounting/ar",
        icon: HandCoins,
        roles: ["owner", "admin"],
      },
      {
        label: "Amazon Payments",
        href: "/accounting/amazon-payments",
        icon: Receipt,
        roles: ["owner", "admin"],
      },
      {
        // Faire customer payments (one per paid order) → journal entries; tick when entered in QBO.
        label: "Faire Payouts",
        href: "/accounting/faire-payouts",
        icon: Receipt,
        roles: ["owner", "admin"],
      },
      {
        // Stripe deposits → the orders each one paid, read live from Stripe.
        label: "Stripe Payouts",
        href: "/accounting/stripe-payouts",
        icon: Landmark,
        roles: ["owner", "admin"],
      },
      {
        // Monthly Inventory → COGS journal entry for QuickBooks Online, from Fishbowl.
        label: "Inventory Journal",
        href: "/accounting/inventory-journal",
        icon: Warehouse,
        roles: ["owner", "admin"],
      },
      {
        // Which QuickBooks Desktop accounts Fishbowl posts to + example postings.
        label: "QuickBooks Connection",
        href: "/accounting/quickbooks-connection",
        icon: Link2,
        roles: ["owner", "admin"],
      },
      {
        // QuickBooks Desktop → Online move: plan, checklists, calendar to 1/1/2027.
        label: "QBO Transition",
        href: "/accounting/qbo-transition",
        icon: CalendarCheck,
        roles: ["owner", "admin"],
      },
      {
        // Current QBD chart of accounts + the proposed clean QBO chart (editable).
        label: "Chart of Accounts",
        href: "/accounting/chart-of-accounts",
        icon: ListTree,
        roles: ["owner", "admin"],
      },
    ],
  },
  {
    // Internal engineering surface: the founder-facing System Handbook (how it
    // all works + where the docs are) and the technical roadmap tracking
    // in-flight work (e.g. the Point B / Synapse connector).
    label: "System",
    icon: Route,
    items: [
      {
        label: "System Handbook",
        href: "/handbook",
        icon: BookOpen,
        roles: ["owner", "admin"],
      },
      {
        // Founder-facing reconciliation kanban: recent orders across statuses,
        // Fishbowl vs Point B, confirmed aligned. Click through for detail.
        label: "Order Check",
        href: "/pointb-check",
        icon: ArrowLeftRight,
        roles: ["owner", "admin"],
      },
      {
        // The live Fishbowl ↔ Point B field mapping for a real order —
        // every field, its value, and who pushes it.
        label: "Point B Fields",
        href: "/pointb-relationships",
        icon: Network,
        roles: ["owner", "admin"],
      },
      {
        label: "Technical Roadmap",
        href: "/technical-roadmap",
        icon: Route,
        roles: ["owner", "admin"],
      },
      {
        // The six-phase plan for creating products from the portal (Fishbowl
        // Part + Product, GS1 UPC). Rule sheet: docs/new-product-setup-rules.md.
        label: "Product Creation Roadmap",
        href: "/product-creation-roadmap",
        icon: PackagePlus,
        roles: ["owner", "admin"],
      },
      {
        // Every question the team asked Sage: who, where, what Sage did and
        // how it ended (table sage_usage_events). Click a row for the full chat.
        label: "Sage Usage",
        href: "/sage-usage",
        icon: Sparkles,
        roles: ["owner", "admin"],
      },
      {
        // Every action Sage can take and the wording she is given for it.
        // The owner can reword one (table sage_tool_rules); admins read.
        label: "Sage Rules",
        href: "/sage-rules",
        icon: ScrollText,
        roles: ["owner", "admin"],
      },
      {
        // What each person added, edited or deleted in FMG, for 30 days
        // (table activity_log, filled by a database trigger). View only.
        label: "Activity Log",
        href: "/activity",
        icon: History,
        roles: ["owner", "admin"],
      },
      {
        // A daily review of the portal: ideas for making it better, each to
        // approve, dismiss or turn into a task (table improvement_ideas, filled
        // by /api/cron/self-improvement and by Claude Code's code review).
        label: "Self Improvement",
        href: "/self-improvement",
        icon: Lightbulb,
        roles: ["owner", "admin"],
      },
    ],
  },
];

/** Filter nav sections for a given role */
export function getNavForRole(role: UserRole | null, payments = false): NavSection[] {
  if (!role) return [];

  return navSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => (payments || !isAmazonPaymentPath(item.href)) && (!item.roles || item.roles.includes(role))),
    }))
    .filter((section) => section.items.length > 0);
}

/** Every nav destination — used to stop a parent path swallowing a child. */
const ALL_NAV_HREFS: string[] = navSections.flatMap((s) =>
  s.items.map((i) => i.href.split("?")[0])
);

/**
 * Whether a nav item points at the page currently being viewed.
 *
 * Most items match on prefix so drill-downs keep their parent lit.
 */
export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/dashboard") return pathname === "/dashboard";
  const base = href.split("?")[0];
  if (pathname === base) return true;
  if (!pathname.startsWith(base + "/")) return false;

  /* Prefix matching keeps drill-downs lit under their parent (/sales-team/<id>
     → Rep Directory), but it must yield when a MORE SPECIFIC nav destination
     owns the path. Without this, /sales-team/portal-preview lights up both
     Rep Directory and Rep Portal Preview at once. */
  return !ALL_NAV_HREFS.some(
    (other) =>
      other.length > base.length &&
      (pathname === other || pathname.startsWith(other + "/"))
  );
}

/** The section containing the active page, if any. Root items have no label. */
export function activeSectionLabel(
  sections: NavSection[],
  pathname: string
): string | null {
  const match = sections.find(
    (s) => s.label && s.items.some((i) => isNavItemActive(pathname, i.href))
  );
  return match?.label ?? null;
}

/** Default landing page per role */
export function getDefaultRoute(role: UserRole | null): string {
  if (role === "rep") return "/portal";
  if (role === "sales") return "/customers";
  if (role === "operations") return "/dashboard"; // Karen's customer-care tab
  if (role === "marketing") return "/dashboard";
  return "/dashboard";
}

/**
 * Paths reachable outside the sidebar (e.g. user dropdown, drill-downs, and
 * legacy aliases). Listed here so the route guard doesn't bounce users away
 * from them. Each entry may carry its own role gate, mirroring NavItem.roles.
 */
const EXTRA_ALLOWED: ReadonlyArray<{ href: string; roles?: UserRole[] }> = [
  { href: "/settings" }, // every signed-in user
  { href: "/apps", roles: WORKSPACE_ROLES }, // Directory stays available by direct link.
  // Key Dates: the yearly deadlines behind the Task List and Sage. Off the
  // sidebar for now; every staff role sees them, owner / admin edits.
  { href: "/key-dates", roles: [...FULL_ACCESS, "sales", "marketing"] },
  // Reports: hidden from the sidebar for now (premature), kept working by link.
  // Every view re-runs the queries under the viewer's role.
  { href: "/reports", roles: [...FULL_ACCESS, "sales", "marketing"] },
  // Customer Service: the storefront chat inbox (support_conversations).
  // Reached from the top-bar headphones icon, not the sidebar.
  { href: "/customer-service", roles: [...FULL_ACCESS, "sales", "marketing", "operations"] },
  { href: "/storefronts/prebookings", roles: [...FULL_ACCESS, "sales", "operations", "marketing"] }, // legacy alias → redirects to /storefronts/purchases?source=prebook
  { href: "/storefronts/feedback", roles: [...FULL_ACCESS, "sales", "marketing", "operations"] }, // legacy alias → redirects to /storefronts/reviews?view=store
  { href: "/storefronts/conversations", roles: [...FULL_ACCESS, "sales", "marketing", "operations"] }, // legacy alias → redirects to /customer-service
  { href: "/help" }, // user guide (user menu + Help assistant), filtered per role
  { href: "/whats-new" }, // release notes (top-bar ? menu), entries filtered per role
  { href: "/integrations", roles: ["owner", "admin"] }, // admin-only integrations + upload history
  { href: "/data", roles: ["owner", "admin"] }, // legacy alias → redirects to /integrations
  { href: "/partners", roles: [...FULL_ACCESS, "sales"] }, // legacy alias → redirects to /storefronts/accounts
  { href: "/storefronts/partners", roles: [...FULL_ACCESS, "sales"] }, // legacy alias → redirects to /storefronts/accounts
  { href: "/fishbowl-sandbox", roles: ["owner", "admin"] }, // internal Fishbowl API scratch page
  // Retired from the nav (prototype, not a live sender) but still reachable so
  // existing links and the manual enrollment tracker don't 404.
  { href: "/workflows", roles: ["owner", "admin", "marketing"] },
  // Rep portal, reachable by admins only as the embedded read-only preview
  // behind /sales-team/portal-preview. Reps get their own allow-list below.
  { href: "/portal", roles: ["owner", "admin"] },
  // Reached from inside another page rather than the sidebar:
  // (/templates moved into the Email section as "Designed Templates")
  { href: "/marketing", roles: [...FULL_ACCESS, "marketing"] }, // legacy tabbed marketing page
  // Off the sidebar (Marketing is Social / Blog / Website / Image Library), but
  // kept reachable for existing links; the same Unsplash photos are in every
  // image picker's "Unsplash" tab.
  { href: "/marketing/photography", roles: [...FULL_ACCESS, "sales", "marketing", "operations"] },
  { href: "/amazon-payments", roles: ["owner", "admin"] }, // legacy alias → redirects to /accounting/amazon-payments
];

/** The browser receives a permission flag, never the account list. */
export function isAmazonPaymentPath(pathname: string): boolean {
  const path = pathname.split(/[?#]/, 1)[0];
  return ["/accounting/amazon-payments", "/amazon-payments"].some((root) => path === root || path.startsWith(root + "/"));
}

/** Get all allowed href paths for a role (used for route guarding) */
export function getAllowedPaths(role: UserRole | null, payments = false): string[] {
  if (!role) return [];
  // External reps live entirely inside the isolated /portal surface and must
  // never reach any internal page. The portal supplies its own nav/chrome.
  if (role === "rep") return ["/portal"];
  const navAllowed = navSections
    .flatMap((s) => s.items)
    .filter((item) => !item.roles || item.roles.includes(role))
    .map((item) => item.href);
  const extraAllowed = EXTRA_ALLOWED
    .filter((e) => !e.roles || e.roles.includes(role))
    .map((e) => e.href);
  return [...navAllowed, ...extraAllowed].filter((href) => payments || !isAmazonPaymentPath(href));
}

/** A page FMG knows about for some role. A path that isn't one is a typo or a
 *  dead link: the route guard leaves it alone so it shows the 404 page instead
 *  of bouncing to the dashboard. Reps still never leave /portal. */
export function isKnownPath(pathname: string): boolean {
  return [...navSections.flatMap((s) => s.items), ...EXTRA_ALLOWED].some(
    (item) => pathname === item.href || pathname.startsWith(item.href + "/"),
  );
}

/** Whether a role may open a path. The most specific page entry that matches
 *  decides, so a page under one the role can open (/inventory/purchasing
 *  under /inventory) still follows its own rule. Reps never leave /portal. */
export function canOpenPath(role: UserRole | null, pathname: string, payments = false): boolean {
  if (!payments && isAmazonPaymentPath(pathname)) return false;
  if (!role) return false;
  if (role === "rep") return pathname === "/portal" || pathname.startsWith("/portal/");
  const matches = [...navSections.flatMap((s) => s.items), ...EXTRA_ALLOWED].filter(
    (item) => pathname === item.href || pathname.startsWith(item.href + "/"),
  );
  if (!matches.length) return false;
  const longest = Math.max(...matches.map((m) => m.href.length));
  return matches
    .filter((m) => m.href.length === longest)
    .some((m) => !m.roles || m.roles.includes(role));
}

/* Flat list for MobileNav */
export const navItems: readonly NavItem[] = navSections.flatMap(
  (s) => s.items
);
