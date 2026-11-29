import { supabaseBrowser } from "@/lib/supabase/browser";

/* Types and display helpers shared by the Discounts page, the New code
   wizard, the code detail drawer and the two small modals. */

export type Discount = {
  id: string;
  code: string;
  brand: "Sassy" | "NI" | "both";
  /** 'free_item' = the matching items are free, bounded by scope_max_items.
   *  'free_shipping' = the code's only effect is waiving shipping. */
  kind: "percent" | "fixed" | "free_item" | "free_shipping";
  value: number;
  /** When true the code waives shipping ($0 shipping line), on top of any
   *  product discount. Always true for kind='free_shipping'. */
  free_shipping: boolean;
  min_subtotal: number | null;
  starts_at: string | null;
  ends_at: string | null;
  active: boolean;
  note: string | null;
  per_customer_limit: number | null;
  unique_codes: boolean;
  created_at: string;
  /** 'include' = only cart lines matching `scope`; 'all' = whole order. */
  scope_kind?: "all" | "include";
  scope?: {
    brands?: string[];
    collections?: string[];
    product_forms?: string[];
    parts?: string[];
  } | null;
  scope_max_items?: number | null;
};

export type Status = "active" | "scheduled" | "expired" | "paused";

/** Per-code usage rolled up from storefront orders, split by store. */
export type Metric = { uses: number; spent: number; discount: number };
export type CodeMetrics = { all: Metric; sassy: Metric; ni: Metric };
export type Batch = { total: number; redeemed: number };
export const ZERO_METRIC: Metric = { uses: 0, spent: 0, discount: 0 };

/** An order that used a code — the detail drawer's list. */
export type DiscountOrder = {
  id: string;
  number: number | null;
  created_at: string;
  store: string | null;
  channel: string | null;
  customer: string;
  total: number;
  discount: number;
  /** The code typed at checkout (the one-time code, for a batch). */
  code: string;
};

export async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Shared input styling. */
export const FIELD_CLS =
  "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-brand-400 focus:outline-none";

/* Brand reads as quiet metadata, not a status — status is the only thing on a
   row that is genuinely a state, so it alone keeps a colour. */
export const BRAND_LABEL: Record<Discount["brand"], string> = {
  Sassy: "Sassy",
  NI: "NI",
  both: "Both stores",
};

export const STATUS_ORDER: Status[] = ["active", "scheduled", "expired", "paused"];

export const STATUS_CHIP: Record<Status, string> = {
  active: "bg-positive-soft text-positive border-positive/20",
  scheduled: "bg-warning-soft text-warning border-warning/20",
  expired: "bg-surface-sunken text-ink-muted border-line",
  paused: "bg-surface-sunken text-ink-muted border-line",
};

export const STATUS_LABEL: Record<Status, string> = {
  active: "Active",
  scheduled: "Scheduled",
  expired: "Expired",
  paused: "Paused",
};

export function discountLabel(d: Pick<Discount, "kind" | "value" | "free_shipping" | "scope_max_items">): string {
  if (d.kind === "free_shipping") return "Free shipping";
  const base =
    d.kind === "free_item"
      ? d.scope_max_items && d.scope_max_items > 1
        ? `${d.scope_max_items} free`
        : "Free item"
      : d.kind === "percent"
        ? `${d.value}% off`
        : `$${Number(d.value).toFixed(2)} off`;
  // Add-on free shipping rides alongside the product discount.
  return d.free_shipping ? `${base} + free ship` : base;
}

/** Short read of what a code is limited to, for the list. */
export function scopeLabel(d: Discount): string | null {
  if (d.scope_kind !== "include") return null;
  const s = d.scope ?? {};
  const all = [...(s.product_forms ?? []), ...(s.collections ?? []), ...(s.brands ?? [])];
  if (all.length === 0) return null;
  return all.length <= 2 ? all.join(", ") : `${all[0]} +${all.length - 1} more`;
}

/** The full rule in words, for the detail view. Levels combine with AND. */
export function scopeSentence(d: Discount): string {
  if (d.scope_kind !== "include") return "Whole order";
  const s = d.scope ?? {};
  const bits = [s.brands, s.collections, s.product_forms]
    .filter((l): l is string[] => !!l && l.length > 0)
    .map((l) => l.join(" or "));
  if (bits.length === 0) return "Whole order";
  const cap = d.scope_max_items
    ? ` — up to ${d.scope_max_items} item${d.scope_max_items === 1 ? "" : "s"} per order`
    : d.kind === "free_item"
      ? " — one per order"
      : "";
  return bits.join(" · ") + cap;
}

export function fmtMoney(n: number): string {
  return (
    "$" +
    (n || 0).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

/** Effective state, factoring in the active flag AND the date window. */
export function statusOf(d: Discount): Status {
  if (!d.active) return "paused";
  const now = Date.now();
  if (d.starts_at && new Date(d.starts_at).getTime() > now) return "scheduled";
  if (d.ends_at && new Date(d.ends_at).getTime() < now) return "expired";
  return "active";
}

export function fmtDate(iso: string): string {
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function dateWindowLabel(d: Pick<Discount, "starts_at" | "ends_at">): string {
  if (d.starts_at && d.ends_at) return `${fmtDate(d.starts_at)} – ${fmtDate(d.ends_at)}`;
  if (d.starts_at) return `starts ${fmtDate(d.starts_at)}`;
  if (d.ends_at) return `ends ${fmtDate(d.ends_at)}`;
  return "always on";
}

/** ISO timestamp → yyyy-mm-dd for an <input type="date">, in local time. */
export function isoToDateInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** yyyy-mm-dd → ISO at the START of that day, in the admin's local time. */
export function startOfDayIso(dateStr: string): string | null {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** yyyy-mm-dd → ISO at the END of that day, so "ends Jul 31" stays valid all day. */
export function endOfDayIso(dateStr: string): string | null {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T23:59:59.999`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
