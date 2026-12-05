"use client";

import clsx from "clsx";
import { authHeader } from "../discounts/shared";
import {
  RETAIL_RESERVE,
  bundleStock,
  type Bundle,
  type BundleBrand,
  type BundleProductOption,
  type BundleSlot,
  type BundleStatus,
} from "@/lib/bundles";
import type { BundleSet } from "@/lib/bundleSets";

export const STATUS_CHIP: Record<BundleStatus, string> = {
  draft: "bg-brand-900/5 text-ink-secondary",
  coming_soon: "bg-warning-soft text-warning",
  live: "bg-brand-50 text-brand-700",
};
export const STATUS_CHOICES: BundleStatus[] = ["draft", "coming_soon", "live"];

export const STORE_SITE: Record<BundleBrand, { name: string; host: string; chip: string }> = {
  NI: { name: "Natural Inspirations", host: "www.redek.io", chip: "bg-emerald-50 text-emerald-800" },
  Sassy: { name: "Sassy + Co", host: "sassyandco.com", chip: "bg-pink-50 text-pink-800" },
};
/** Storefronts that show bundles. Sassy's doesn't read them yet. */
export const STORES_WITH_BUNDLES: BundleBrand[] = ["NI"];

export type BundleData = {
  bundles: Bundle[];
  sets: BundleSet[];
  setsReady: boolean;
  setsHint: string | null;
  products: BundleProductOption[];
};

export class BundleApiError extends Error {
  needsMigration: boolean;
  constructor(message: string, needsMigration = false) {
    super(message);
    this.needsMigration = needsMigration;
  }
}

/** One call to the bundle API. Throws what to tell the person. */
export async function bundleApi<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api/bundles${path}`, {
      method,
      cache: "no-store",
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(await authHeader()) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new BundleApiError("Couldn't reach the server. Check your connection and try again.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new BundleApiError(json?.error ?? `That didn't work (${res.status}). Try again.`, !!json?.needsMigration);
  return json as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "That didn't work. Try again.");

/** Whether the stock allows the bundle: sold out and why, or how many more. */
export function StockLine({
  bundle,
  products,
  detailed = false,
}: {
  bundle: { brand: BundleBrand; slots: BundleSlot[]; same_scent: boolean; sell_short: boolean };
  products: BundleProductOption[];
  detailed?: boolean;
}) {
  const { canMake, out, tightest, without } = bundleStock(bundle, products.filter((p) => p.brand === bundle.brand));
  if (out.length || canMake === 0) {
    const text = out.length ? `Sold out: ${out.join(", ")}` : "Sold out: no scent has every piece";
    return detailed ? (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {text}. Shoppers see it as sold out and can ask to be emailed; it goes back on sale by itself when the stock
        does.
      </div>
    ) : (
      <span className="text-red-700">{text}</span>
    );
  }
  if (without.length) {
    return detailed ? (
      <div className="rounded-xl border border-warning/20 bg-warning-soft px-4 py-3 text-sm text-warning">
        Selling without {without.join(", ")} (sold out). Shoppers are told plainly and save the same percentage on the
        rest; it rejoins the bundle by itself when the stock does.
      </div>
    ) : (
      <span className="text-warning">Without {without.join(", ")}</span>
    );
  }
  if (canMake == null) return detailed ? null : <span className="text-ink-subtle">Not counted</span>;
  const low = canMake <= 50;
  return detailed ? (
    <p className={clsx("text-sm", low ? "text-warning" : "text-ink-muted")}>
      Stock for about {canMake.toLocaleString("en-US")} more{tightest ? `, limited by ${tightest}` : ""}. Shared with
      ordinary sales of the same products, after the {RETAIL_RESERVE} kept in reserve of each.
    </p>
  ) : (
    <span className={clsx("tabular-nums", low ? "text-warning" : "text-ink")}>{canMake.toLocaleString("en-US")}</span>
  );
}

export const btnPrimary =
  "inline-flex items-center justify-center gap-1.5 rounded-lg bg-brand-700 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:opacity-50";
export const btnLine =
  "inline-flex items-center justify-center gap-1.5 rounded-lg border border-brand-900/10 bg-white/75 px-3 py-1.5 text-sm font-medium text-ink transition hover:bg-white disabled:opacity-50";
/** A frosted panel for the editor. No backdrop blur on purpose: a blurred card
 *  traps the product picker's list underneath the card after it. */
export const cardCls =
  "rounded-[1.375rem] border border-white/95 bg-white/80 shadow-[inset_0_1px_0_#fff,0_0_0_1px_rgb(16_41_58/0.035),0_22px_48px_-24px_rgb(16_41_58/0.3)]";
export const labelCls = "mb-1 block text-xs font-medium text-ink-muted";

/** Why a bundle's editor can't keep going: it needs its database update. */
export function MigrationNote({ text }: { text: string }) {
  return (
    <div className="rounded-xl border border-warning/20 bg-warning-soft px-4 py-3 text-sm text-warning">
      One step to activate: run{" "}
      <code className="rounded bg-white px-1.5 py-0.5 text-[12px]">npx supabase db push</code> from the fmg folder, then
      refresh. {text}
    </div>
  );
}

/** A plain dialog. Escape and the backdrop close it. */
export function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/40 p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={clsx("w-full rounded-2xl bg-white p-6 shadow-xl", wide ? "max-w-2xl" : "max-w-lg")}
      >
        <h2 className="font-display text-2xl leading-tight text-ink">{title}</h2>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}
