"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, Check, Gift, Loader2, Plus, Trash2, X } from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { useBrand } from "@/components/BrandContext";
import ProductMultiSelect from "./bundles/ProductMultiSelect";
import { FIELD_CLS, authHeader, fmtMoney } from "./discounts/shared";
import {
  BUNDLE_STATUS_LABEL,
  RETAIL_RESERVE,
  bundleStock,
  piecesPrice,
  saleProblem,
  slugify,
  typeKey,
  typeLabel,
  type Bundle,
  type BundleBrand,
  type BundleProductOption,
  type BundleSlot,
  type BundleStatus,
} from "@/lib/bundles";

/**
 * Catalog → Bundles. A predetermined grouping of products that saves a
 * percentage when bought together — website only, retail only. Nothing is
 * created in Products or Fishbowl: the storefront spots the grouping in a bag
 * and orders arrive as their real parts. A gift set is a bundle that is also
 * featured in the Gifts + Bundles menu.
 *
 * The list is on the left; the bundle being worked on fills the right. Nothing
 * reaches the storefront while it is a draft.
 */

/** What the editor holds: a saved bundle, or a new one not yet saved (no id). */
type Draft = Omit<Bundle, "id" | "created_at" | "updated_at" | "percent_off"> & {
  id: string | null;
  /** Kept as typed, so "12." doesn't jump while it's being entered. */
  percent_off: string;
};

const blank = (brand: BundleBrand): Draft => ({
  id: null,
  brand,
  slug: "",
  name: "",
  short_description: "",
  long_description: "",
  benefits: "",
  images: [],
  slots: [],
  same_scent: false,
  percent_off: "",
  status: "draft",
  is_gift: false,
  coming_label: null,
  remind: false,
  sort_order: 0,
});

const toDraft = (b: Bundle): Draft => ({ ...b, percent_off: b.percent_off == null ? "" : String(b.percent_off) });

const STATUS_CHIP: Record<BundleStatus, string> = {
  draft: "bg-surface-sunken text-ink-secondary",
  coming_soon: "bg-warning-soft text-warning",
  live: "bg-brand-50 text-brand-700",
};

const STATUS_CHOICES: BundleStatus[] = ["draft", "coming_soon", "live"];

const STORE_SITE: Record<BundleBrand, { name: string; host: string; chip: string }> = {
  NI: { name: "Natural Inspirations", host: "www.redek.io", chip: "bg-emerald-50 text-emerald-800" },
  Sassy: { name: "Sassy + Co", host: "sassyandco.com", chip: "bg-pink-50 text-pink-800" },
};
/** Storefronts that show bundles. Sassy's doesn't read them yet. */
const STORES_WITH_BUNDLES: BundleBrand[] = ["NI"];

const label = "mb-1 block text-xs font-medium text-ink-muted";

/** Whether the stock allows the bundle: sold out and why, or how many more. */
function StockLine({
  bundle,
  products,
  detailed = false,
}: {
  bundle: { brand: BundleBrand; slots: BundleSlot[]; same_scent: boolean };
  products: BundleProductOption[];
  detailed?: boolean;
}) {
  const { canMake, out, tightest } = bundleStock(bundle, products.filter((p) => p.brand === bundle.brand));
  if (out.length || canMake === 0) {
    const text = out.length ? `Sold out: ${out.join(", ")}` : "Sold out: no scent has every piece";
    return detailed ? (
      <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        {text}. Shoppers see it as sold out and can ask to be emailed; it goes back on sale by itself when the stock
        does.
      </div>
    ) : (
      <span className="mt-1.5 block text-xs font-medium text-red-700">{text}</span>
    );
  }
  if (canMake == null) return null;
  const low = canMake <= 50;
  const text = `Stock for about ${canMake.toLocaleString("en-US")} more`;
  return detailed ? (
    <p className={clsx("text-sm", low ? "text-warning" : "text-ink-muted")}>
      {text}
      {tightest ? `, limited by ${tightest}` : ""}. Shared with ordinary sales of the same products, after the {RETAIL_RESERVE} kept
      in reserve of each.
    </p>
  ) : low ? (
    <span className="mt-1.5 block text-xs font-medium text-warning">{text}</span>
  ) : null;
}

export default function BundlesPage() {
  const { brand: storeFilter } = useBrand(); // "all" | "Sassy" | "NI"
  const [sets, setSets] = useState<Bundle[]>([]);
  const [products, setProducts] = useState<BundleProductOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [needsMigration, setNeedsMigration] = useState(false);

  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [typeChoice, setTypeChoice] = useState("");
  const [typedPiece, setTypedPiece] = useState("");
  const [imageUrl, setImageUrl] = useState("");

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/bundles", { headers: await authHeader(), cache: "no-store" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setNeedsMigration(!!json?.needsMigration);
        setError(json?.error ?? `Couldn't load (${res.status})`);
        return;
      }
      setError(null);
      setNeedsMigration(false);
      setSets(json.bundles as Bundle[]);
      setProducts(json.products as BundleProductOption[]);
    } catch {
      setError("Couldn't reach the server.");
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await reload();
      setLoading(false);
    })();
  }, [reload]);

  const byPart = useMemo(() => new Map(products.map((p) => [p.part, p])), [products]);
  // Product types with how many scents each comes in, for "any scent" pieces.
  const types = useMemo(() => {
    const seen = new Map<string, { label: string; count: number }>();
    for (const p of products) {
      if (p.brand !== (draft?.brand ?? "NI")) continue;
      const k = typeKey(p.form);
      const t = seen.get(k) ?? { label: typeLabel(p.form), count: 0 };
      t.count += 1;
      seen.set(k, t);
    }
    return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [products, draft?.brand]);
  const listed = useMemo(
    () => sets.filter((s) => storeFilter === "all" || s.brand === storeFilter),
    [sets, storeFilter],
  );

  const edit = (patch: Partial<Draft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
    setDirty(true);
    setSavedAt(null);
  };

  /** Switch what's open, checking first if there is unsaved work. */
  const open = (next: Draft | null) => {
    if (dirty && !window.confirm("Leave without saving your changes to this bundle?")) return;
    setDraft(next);
    setDirty(false);
    setSaveError(null);
    setSavedAt(null);
    setConfirmDelete(false);
  };

  async function save() {
    if (!draft) return;
    setSaving(true);
    setSaveError(null);
    try {
      const { id, percent_off, ...rest } = draft;
      const body = { ...rest, slug: rest.slug || slugify(rest.name), percent_off: percent_off.trim() === "" ? null : Number(percent_off) };
      const res = await fetch("/api/bundles", {
        method: id ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify(id ? { id, ...body } : body),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setSaveError(json?.error ?? `Couldn't save (${res.status})`);
        return;
      }
      const saved = json.bundle as Bundle;
      setSets((all) => (id ? all.map((s) => (s.id === id ? saved : s)) : [...all, saved]));
      setDraft(toDraft(saved));
      setDirty(false);
      setSavedAt(Date.now());
    } catch {
      setSaveError("Couldn't reach the server.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!draft?.id) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/bundles?id=${draft.id}`, { method: "DELETE", headers: await authHeader() });
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        setSaveError(json?.error ?? `Couldn't delete (${res.status})`);
        return;
      }
      setSets((all) => all.filter((s) => s.id !== draft.id));
      setDraft(null);
      setDirty(false);
    } catch {
      setSaveError("Couldn't reach the server.");
    } finally {
      setSaving(false);
      setConfirmDelete(false);
    }
  }

  /* ─── Pieces ─── */

  const addSlot = (slot: BundleSlot) => {
    if (!draft) return;
    const same = draft.slots.findIndex(
      (x) =>
        (x.kind === "product" && slot.kind === "product" && x.part === slot.part) ||
        (x.kind === "type" && slot.kind === "type" && typeKey(x.type) === typeKey(slot.type)),
    );
    edit({
      slots:
        same >= 0
          ? draft.slots.map((x, i) => (i === same ? { ...x, quantity: Math.min(24, x.quantity + 1) } : x))
          : [...draft.slots, slot],
    });
  };
  const addTyped = () => {
    const name = typedPiece.trim();
    if (!name) return;
    addSlot({ kind: "note", name, quantity: 1 });
    setTypedPiece("");
  };
  const setSlot = (i: number, patch: { name?: string; quantity?: number }) =>
    draft && edit({ slots: draft.slots.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
  const moveSlot = (i: number, dir: -1 | 1) => {
    if (!draft) return;
    const j = i + dir;
    if (j < 0 || j >= draft.slots.length) return;
    const slots = [...draft.slots];
    [slots[i], slots[j]] = [slots[j], slots[i]];
    edit({ slots });
  };

  const toggleProduct = (p: BundleProductOption) =>
    draft &&
    edit({
      slots: draft.slots.some((x) => x.kind === "product" && x.part === p.part)
        ? draft.slots.filter((x) => !(x.kind === "product" && x.part === p.part))
        : [...draft.slots, { kind: "product", part: p.part, name: p.label, quantity: 1 }],
    });

  // Photos Julie can tick: the ones already on the pieces she added.
  const suggestedImages = useMemo(() => {
    if (!draft) return [];
    const urls = draft.slots.flatMap((x) =>
      x.kind === "product"
        ? (byPart.get(x.part)?.images ?? [])
        : x.kind === "type"
          ? products.filter((p) => p.brand === draft.brand && typeKey(p.form) === typeKey(x.type)).slice(0, 3).flatMap((p) => p.images.slice(0, 1))
          : [],
    );
    return Array.from(new Set(urls)).slice(0, 16);
  }, [draft, byPart, products]);

  const toggleImage = (url: string) =>
    draft &&
    edit({ images: draft.images.includes(url) ? draft.images.filter((u) => u !== url) : [...draft.images, url].slice(0, 12) });

  const pieces = draft ? piecesPrice(draft.slots, products.filter((p) => p.brand === draft.brand)) : { low: 0, high: 0 };
  const pct = draft ? Number(draft.percent_off) || 0 : 0;
  const range = (a: number, b: number) => (b - a > 0.004 ? `${fmtMoney(a)} – ${fmtMoney(b)}` : fmtMoney(a));
  const notForSale = draft
    ? saleProblem({ slots: draft.slots, percent_off: draft.percent_off.trim() === "" ? null : Number(draft.percent_off) })
    : null;
  const address = draft ? draft.slug || slugify(draft.name) : "";

  return (
    <div className="w-full space-y-5 p-6 md:px-8">
      <PageMeta
        title="Bundles"
        description="Products that save a percentage when bought together. Website and retail only — nothing is added to Products or Fishbowl."
      />

      {needsMigration ? (
        <div className="flex items-start gap-2 rounded-xl border border-warning/20 bg-warning-soft px-4 py-3 text-sm text-warning">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>
            One step to activate: bundles ship with a pending database migration — run{" "}
            <code className="rounded bg-surface px-1.5 py-0.5 text-[12px]">npx supabase db push</code> from the fmg
            folder, then refresh.
          </span>
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[18rem_minmax(0,1fr)]">
        {/* ── The sets ── */}
        <div className="space-y-3">
          <button
            type="button"
            disabled={needsMigration}
            onClick={() => open(blank("NI"))}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-brand-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-50"
          >
            <Plus size={15} /> New bundle
          </button>
          <div className="overflow-hidden rounded-xl border border-line bg-surface">
            {loading ? (
              <div className="flex items-center gap-2 px-4 py-6 text-sm text-ink-muted">
                <Loader2 size={14} className="animate-spin" /> Loading…
              </div>
            ) : listed.length === 0 ? (
              <p className="px-4 py-6 text-sm text-ink-muted">
                {sets.length > 0
                  ? `${sets.length} bundles are hidden because the store filter in the top bar is set to ${storeFilter}. Choose All or NI to see them.`
                  : "No bundles yet. Start one with the button above."}
              </p>
            ) : (
              <ul className="divide-y divide-line">
                {listed.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => open(toDraft(s))}
                      className={clsx(
                        "block w-full px-4 py-3 text-left transition hover:bg-surface-sunken",
                        draft?.id === s.id && "bg-brand-50/50",
                      )}
                    >
                      <span className="block truncate text-sm font-medium text-ink">{s.name}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                        <span className={clsx("rounded px-1.5 py-0.5 font-medium", STORE_SITE[s.brand].chip)}>
                          {STORE_SITE[s.brand].name}
                        </span>
                        <span className={clsx("rounded px-1.5 py-0.5 font-medium", STATUS_CHIP[s.status])}>
                          {BUNDLE_STATUS_LABEL[s.status]}
                        </span>
                        <span>
                          {s.slots.reduce((n, x) => n + x.quantity, 0)} pieces
                        </span>
                        {s.percent_off != null ? <span>{s.percent_off}% off</span> : null}
                        {s.is_gift ? <span>In menu</span> : null}
                      </span>
                      <StockLine bundle={s} products={products} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* ── The set being worked on ── */}
        {!draft ? (
          <div className="flex min-h-[16rem] flex-col items-center justify-center rounded-xl border border-dashed border-line px-6 py-12 text-center">
            <Gift size={22} className="text-ink-subtle" />
            <p className="mt-3 text-sm text-ink-muted">Choose a bundle on the left, or start a new one.</p>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Save bar */}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{draft.name || "New bundle"}</p>
                <p className="truncate text-xs text-ink-muted">
                  {draft.status === "draft"
                    ? "Draft — not on the storefront."
                    : "Shows on "}
                  {draft.status !== "draft" ? (
                    // Only a saved address has a page to open.
                    draft.id && !dirty && STORES_WITH_BUNDLES.includes(draft.brand) ? (
                      <a
                        href={`https://${STORE_SITE[draft.brand].host}/bundles/${address}`}
                        target="_blank"
                        rel="noreferrer"
                        className="underline underline-offset-2 hover:text-ink"
                      >
                        {STORE_SITE[draft.brand].name}: {STORE_SITE[draft.brand].host}/bundles/{address}
                      </a>
                    ) : (
                      `${STORE_SITE[draft.brand].name}: ${STORE_SITE[draft.brand].host}/bundles/${address || "…"}`
                    )
                  ) : null}
                </p>
              </div>
              {savedAt && !dirty ? (
                <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                  <Check size={13} /> Saved
                </span>
              ) : null}
              <button
                type="button"
                onClick={save}
                disabled={saving || !dirty}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-900 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-brand-700 disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : null}
                {draft.id ? "Save changes" : "Create bundle"}
              </button>
            </div>
            {saveError ? (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{saveError}</div>
            ) : null}

            {draft.slots.length ? (
              <StockLine bundle={draft} products={products} detailed />
            ) : null}

            {/* Basics */}
            <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">The bundle</h2>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="md:col-span-2">
                  <label className={label} htmlFor="bundle-name">Name</label>
                  <input
                    id="bundle-name"
                    value={draft.name}
                    onChange={(e) => edit({ name: e.target.value })}
                    placeholder="Cyprès Indulgence for Him"
                    className={FIELD_CLS}
                  />
                </div>
                <div>
                  <label className={label} htmlFor="bundle-brand">Shows on</label>
                  <select
                    id="bundle-brand"
                    value={draft.brand}
                    onChange={(e) => edit({ brand: e.target.value as BundleBrand })}
                    // Pieces come from one store's products: changing store with pieces added would orphan them.
                    disabled={draft.slots.length > 0}
                    className={FIELD_CLS}
                  >
                    {(Object.keys(STORE_SITE) as BundleBrand[]).map((b) => {
                      const ready = STORES_WITH_BUNDLES.includes(b);
                      return (
                        <option key={b} value={b} disabled={!ready && draft.brand !== b}>
                          {STORE_SITE[b].name} ({STORE_SITE[b].host}){ready ? "" : ", not available yet"}
                        </option>
                      );
                    })}
                  </select>
                  <p className="mt-1.5 text-xs text-ink-muted">
                    A bundle shows on this store only, and uses only its products.
                    {draft.slots.length > 0 ? " To change the store, remove its pieces first." : ""}
                  </p>
                </div>
                <div>
                  <label className={label} htmlFor="bundle-status">Status</label>
                  <select
                    id="bundle-status"
                    value={draft.status}
                    onChange={(e) => edit({ status: e.target.value as BundleStatus })}
                    className={FIELD_CLS}
                  >
                    {STATUS_CHOICES.map((s) => (
                      <option key={s} value={s} disabled={s === "live" && !!notForSale && draft.status !== "live"}>
                        {BUNDLE_STATUS_LABEL[s]}
                      </option>
                    ))}
                  </select>
                  {notForSale ? <p className="mt-1.5 text-xs text-ink-muted">Can&apos;t go on sale yet: {notForSale}</p> : null}
                  <label className="mt-2 flex items-center gap-2 text-sm text-ink">
                    <input type="checkbox" checked={draft.is_gift} onChange={(e) => edit({ is_gift: e.target.checked })} />
                    Feature it in the Gifts + Bundles menu
                  </label>
                </div>
                <div>
                  <label className={label} htmlFor="bundle-slug">Page address</label>
                  <div className="flex items-center gap-1.5">
                    <span className="shrink-0 text-sm text-ink-muted">/bundles/</span>
                    <input
                      id="bundle-slug"
                      value={draft.slug}
                      onChange={(e) => edit({ slug: e.target.value })}
                      onBlur={(e) => edit({ slug: slugify(e.target.value) })}
                      placeholder={slugify(draft.name) || "cypres-indulgence"}
                      className={FIELD_CLS}
                    />
                  </div>
                </div>
                {draft.status === "coming_soon" ? (
                  <div>
                    <label className={label} htmlFor="bundle-coming">Launch note</label>
                    <input
                      id="bundle-coming"
                      value={draft.coming_label ?? ""}
                      onChange={(e) => edit({ coming_label: e.target.value })}
                      placeholder="Coming 12/2026"
                      className={FIELD_CLS}
                    />
                    <label className="mt-2 flex items-center gap-2 text-sm text-ink">
                      <input type="checkbox" checked={draft.remind} onChange={(e) => edit({ remind: e.target.checked })} />
                      Offer a “Remind me” email signup
                    </label>
                  </div>
                ) : null}
              </div>
            </section>

            {/* Pieces */}
            <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-sm font-semibold text-ink">What&apos;s included</h2>
                <span className="text-xs text-ink-muted">
                  {draft.slots.reduce((n, x) => n + x.quantity, 0)} pieces
                  {pieces.high > 0 ? ` · ${range(pieces.low, pieces.high)} bought separately` : ""}
                </span>
              </div>

              {/* Above the list, so it stays put while products are ticked. */}
              <ProductMultiSelect
                key={draft.id ?? "new"}
                labelText="Products in this bundle"
                products={products.filter((p) => p.brand === draft.brand)}
                selected={draft.slots.flatMap((x) => (x.kind === "product" ? [x.part] : []))}
                full={draft.slots.reduce((n, x) => n + x.quantity, 0) >= 24}
                onToggle={toggleProduct}
              />

              {draft.slots.length === 0 ? (
                <p className="rounded-lg border border-dashed border-line px-4 py-5 text-sm text-ink-muted">
                  Nothing in the bundle yet. Choose its products above, or any scent of a product type below.
                </p>
              ) : (
                <ul className="divide-y divide-line rounded-lg border border-line">
                  {draft.slots.map((x, i) => {
                    const prod = x.kind === "product" ? byPart.get(x.part) : null;
                    return (
                      <li key={`${x.kind}-${x.kind === "product" ? x.part : x.kind === "type" ? x.type : "note"}-${i}`} className="flex items-center gap-3 px-3 py-2.5">
                        <div className="flex flex-col">
                          <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => moveSlot(i, -1)} className="text-ink-subtle hover:text-ink disabled:opacity-30">
                            <ArrowUp size={13} />
                          </button>
                          <button type="button" aria-label="Move down" disabled={i === draft.slots.length - 1} onClick={() => moveSlot(i, 1)} className="text-ink-subtle hover:text-ink disabled:opacity-30">
                            <ArrowDown size={13} />
                          </button>
                        </div>
                        <div className="min-w-0 flex-1">
                          <input
                            value={x.name}
                            onChange={(e) => setSlot(i, { name: e.target.value })}
                            aria-label="Name shown on the bundle page"
                            className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-sm font-medium text-ink hover:border-line focus:border-brand-400 focus:outline-none"
                          />
                          <p className="px-1 text-xs text-ink-muted">
                            {x.kind === "product"
                              ? prod
                                ? `${prod.label} · ${x.part}${prod.msrp != null ? ` · ${fmtMoney(prod.msrp)}` : ""}`
                                : `${x.part} · not in the retail shop, so the bundle can't be bought`
                              : x.kind === "type"
                                ? `Any scent of ${x.type}`
                                : "Not a product yet — the bundle can't go on sale with this in it"}
                          </p>
                        </div>
                        <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                          Qty
                          <input
                            type="number"
                            min={1}
                            max={24}
                            value={x.quantity}
                            onChange={(e) => setSlot(i, { quantity: Math.max(1, Math.min(24, Math.floor(Number(e.target.value) || 1))) })}
                            className="w-14 rounded-lg border border-line bg-surface px-2 py-1 text-sm text-ink focus:border-brand-400 focus:outline-none"
                          />
                        </label>
                        <button
                          type="button"
                          aria-label={`Remove ${x.name}`}
                          onClick={() => edit({ slots: draft.slots.filter((_, k) => k !== i) })}
                          className="rounded p-1 text-ink-subtle hover:bg-red-50 hover:text-red-700"
                        >
                          <X size={14} />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              {draft.slots.some((x) => x.kind === "type") ? (
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={draft.same_scent} onChange={(e) => edit({ same_scent: e.target.checked })} />
                  Every piece has to be the same scent
                </label>
              ) : null}

              <div className="grid gap-4 md:grid-cols-2">
                  <div>
                  <label className={label} htmlFor="bundle-type">Or any scent of a product type</label>
                  <div className="flex gap-2">
                    <select id="bundle-type" value={typeChoice} onChange={(e) => setTypeChoice(e.target.value)} className={FIELD_CLS}>
                      <option value="">Choose a type…</option>
                      {types.map((t) => (
                        <option key={t.label} value={t.label}>
                          {t.label} ({t.count})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!typeChoice}
                      onClick={() => {
                        addSlot({ kind: "type", type: typeChoice, name: typeChoice, quantity: 1 });
                        setTypeChoice("");
                      }}
                      className="shrink-0 rounded-lg border border-line px-3 py-2 text-sm font-medium text-ink transition hover:bg-surface-sunken disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>
                  </div>
                  <div>
                  <label className={label} htmlFor="bundle-typed">Or a piece that isn&apos;t a product yet (coming soon only)</label>
                  <div className="flex gap-2">
                    <input
                      id="bundle-typed"
                      value={typedPiece}
                      onChange={(e) => setTypedPiece(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          addTyped();
                        }
                      }}
                      placeholder="Cyprès Candle"
                      className={FIELD_CLS}
                    />
                    <button
                      type="button"
                      onClick={addTyped}
                      disabled={!typedPiece.trim()}
                      className="shrink-0 rounded-lg border border-line px-3 py-2 text-sm font-medium text-ink transition hover:bg-surface-sunken disabled:opacity-50"
                    >
                      Add
                    </button>
                  </div>
                  </div>
              </div>
            </section>

            {/* Saving */}
            <section className="space-y-3 rounded-xl border border-line bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">Saving</h2>
              <div className="flex flex-wrap items-end gap-4">
                <div>
                  <label className={label} htmlFor="bundle-pct">Percent off the pieces</label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="bundle-pct"
                      inputMode="decimal"
                      value={draft.percent_off}
                      onChange={(e) => edit({ percent_off: e.target.value.replace(/[^0-9.]/g, "") })}
                      placeholder="15"
                      className={clsx(FIELD_CLS, "w-24")}
                    />
                    <span className="text-sm text-ink-muted">%</span>
                  </div>
                </div>
                <p className="pb-2 text-sm text-ink-muted">
                  {pieces.high <= 0
                    ? "Add pieces to see the price."
                    : pct > 0
                      ? `${range(pieces.low, pieces.high)} separately, ${range(pieces.low * (1 - pct / 100), pieces.high * (1 - pct / 100))} together.`
                      : `${range(pieces.low, pieces.high)} bought separately.`}
                </p>
              </div>
              <p className="text-xs text-ink-muted">
                It comes off by itself whenever a bag holds these pieces, however they got there. Each item counts once,
                and shoppers get the combination that saves the most. A percentage code and bundles don&apos;t add up:
                whichever saves more applies. Store credit and free shipping always stack. Wholesale never sees bundles.
              </p>
            </section>

            {/* Words */}
            <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
              <h2 className="text-sm font-semibold text-ink">Words</h2>
              <div>
                <label className={label} htmlFor="bundle-short">Short description</label>
                <textarea
                  id="bundle-short"
                  rows={3}
                  value={draft.short_description}
                  onChange={(e) => edit({ short_description: e.target.value })}
                  className={FIELD_CLS}
                />
              </div>
              <div>
                <label className={label} htmlFor="bundle-long">Long description</label>
                <textarea
                  id="bundle-long"
                  rows={8}
                  value={draft.long_description}
                  onChange={(e) => edit({ long_description: e.target.value })}
                  placeholder="Leave a blank line between paragraphs. A short first line with no full stop becomes the heading."
                  className={FIELD_CLS}
                />
              </div>
              <div>
                <label className={label} htmlFor="bundle-benefits">Benefits — one per line</label>
                <textarea
                  id="bundle-benefits"
                  rows={7}
                  value={draft.benefits}
                  onChange={(e) => edit({ benefits: e.target.value })}
                  placeholder={"Complete Head-to-Toe Care – Nine coordinated essentials…\nSignature Cyprès Fragrance – Fresh, woodsy and sophisticated…"}
                  className={FIELD_CLS}
                />
                <p className="mt-1 text-xs text-ink-muted">
                  Text before a dash is shown as the benefit&apos;s title.
                </p>
              </div>
            </section>

            {/* Photos */}
            <section className="space-y-4 rounded-xl border border-line bg-surface p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="text-sm font-semibold text-ink">Photos</h2>
                <span className="text-xs text-ink-muted">The first is the lead photo.</span>
              </div>
              {draft.images.length ? (
                <ul className="flex flex-wrap gap-3">
                  {draft.images.map((url, i) => (
                    <li key={url} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={url} alt="" className="h-24 w-24 rounded-lg border border-line object-cover" />
                      {i === 0 ? (
                        <span className="absolute left-1 top-1 rounded bg-brand-900 px-1.5 py-0.5 text-[10px] font-medium text-white">
                          Lead
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => edit({ images: [url, ...draft.images.filter((u) => u !== url)] })}
                          className="absolute left-1 top-1 rounded bg-surface/90 px-1.5 py-0.5 text-[10px] font-medium text-ink hover:bg-surface"
                        >
                          Make lead
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label="Remove photo"
                        onClick={() => toggleImage(url)}
                        className="absolute right-1 top-1 rounded bg-surface/90 p-0.5 text-ink hover:bg-red-50 hover:text-red-700"
                      >
                        <X size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-ink-muted">
                  No photos chosen. Without one, the bundle page opens on its pieces&apos; own product photos.
                </p>
              )}
              {suggestedImages.some((u) => !draft.images.includes(u)) ? (
                <div>
                  <p className={label}>From the pieces in this bundle — click to add</p>
                  <ul className="flex flex-wrap gap-2">
                    {suggestedImages
                      .filter((u) => !draft.images.includes(u))
                      .map((url) => (
                        <li key={url}>
                          <button type="button" onClick={() => toggleImage(url)} className="block rounded-lg border border-line transition hover:border-brand-400">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={url} alt="" loading="lazy" className="h-16 w-16 rounded-lg object-cover" />
                          </button>
                        </li>
                      ))}
                  </ul>
                </div>
              ) : null}
              <div>
                <label className={label} htmlFor="bundle-image-url">Or paste a photo&apos;s web address (from the Image Library)</label>
                <div className="flex gap-2">
                  <input
                    id="bundle-image-url"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="https://…"
                    className={FIELD_CLS}
                  />
                  <button
                    type="button"
                    disabled={!/^https:\/\/\S+$/i.test(imageUrl.trim())}
                    onClick={() => {
                      const url = imageUrl.trim();
                      if (!draft.images.includes(url)) edit({ images: [...draft.images, url].slice(0, 12) });
                      setImageUrl("");
                    }}
                    className="shrink-0 rounded-lg border border-line px-3 py-2 text-sm font-medium text-ink transition hover:bg-surface-sunken disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
              </div>
            </section>

            {draft.id ? (
              <div className="flex items-center justify-end gap-2">
                {confirmDelete ? (
                  <>
                    <span className="text-sm text-ink-muted">Delete this bundle and its page?</span>
                    <button type="button" onClick={remove} disabled={saving} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                      Delete
                    </button>
                    <button type="button" onClick={() => setConfirmDelete(false)} className="rounded-lg px-3 py-1.5 text-sm text-ink-muted hover:text-ink">
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm text-ink-muted transition hover:bg-red-50 hover:text-red-700"
                  >
                    <Trash2 size={14} /> Delete bundle
                  </button>
                )}
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
