"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import {
  BRAND_LABEL,
  FIELD_CLS,
  authHeader,
  discountLabel,
  endOfDayIso,
  fmtDate,
  isoToDateInput,
  startOfDayIso,
  type Discount,
} from "./shared";

/**
 * New code / Edit code — one question per step, in the same order Sage asks
 * them: the code and store, what it gives, which products, limits, then a
 * read-back before anything is saved.
 *
 * The old form showed all of this at once. Most codes need three answers, and
 * the one setting that can quietly change how much money a code gives away
 * (product scope) was easy to skim past; a step each makes every answer a
 * deliberate one, and the Review step states the result in plain words.
 */

type StepKey = "code" | "discount" | "products" | "limits" | "review";
const STEPS: { key: StepKey; label: string }[] = [
  { key: "code", label: "Code" },
  { key: "discount", label: "Discount" },
  { key: "products", label: "Products" },
  { key: "limits", label: "Limits" },
  { key: "review", label: "Review" },
];

const QUICK_AMOUNTS: Record<"percent" | "fixed", string[]> = {
  percent: ["10", "15", "20", "25"],
  fixed: ["5", "10", "15", "20"],
};

export default function DiscountWizard({
  editing,
  onClose,
  onSaved,
}: {
  /** The code being edited, or null for a new one. */
  editing: Discount | null;
  onClose: () => void;
  /** `reload` = codes were generated, so batch counts need a refetch.
   *  `warning` = saved, but something after it failed (shown on the page). */
  onSaved: (saved: Discount, opts: { reload: boolean; warning?: string }) => void;
}) {
  const sc = editing?.scope ?? {};
  const [code, setCode] = useState(editing?.code ?? "");
  const [brand, setBrand] = useState<Discount["brand"]>(editing?.brand ?? "both");
  const [kind, setKind] = useState<Discount["kind"]>(editing?.kind ?? "percent");
  const [value, setValue] = useState(
    editing && (editing.kind === "percent" || editing.kind === "fixed") ? String(editing.value) : "",
  );
  const [freeShipping, setFreeShipping] = useState(editing?.free_shipping === true);
  const [minSubtotal, setMinSubtotal] = useState(editing?.min_subtotal != null ? String(editing.min_subtotal) : "");
  const [startsAt, setStartsAt] = useState(isoToDateInput(editing?.starts_at ?? null));
  const [endsAt, setEndsAt] = useState(isoToDateInput(editing?.ends_at ?? null));
  const [note, setNote] = useState(editing?.note ?? "");
  const [perCustomerLimit, setPerCustomerLimit] = useState(
    editing?.per_customer_limit != null ? String(editing.per_customer_limit) : "",
  );
  const [uniqueCodes, setUniqueCodes] = useState(editing?.unique_codes ?? false);
  const [genCount, setGenCount] = useState("");

  /* Product scope — "50% off hand creme", "free travel candle". Matchers run
     against the fields storefront_products already exposes, so checkout can
     judge a cart line without extra lookups. Round-tripped on edit, or saving
     a scoped code would quietly widen it back to the whole order. */
  const [scopeOn, setScopeOn] = useState(editing?.scope_kind === "include");
  const [scopeBrands, setScopeBrands] = useState<string[]>(sc.brands ?? []);
  const [scopeCollections, setScopeCollections] = useState<string[]>(sc.collections ?? []);
  const [scopeForms, setScopeForms] = useState<string[]>(sc.product_forms ?? []);
  const [scopeMaxItems, setScopeMaxItems] = useState(
    editing?.scope_max_items != null ? String(editing.scope_max_items) : "",
  );

  const [step, setStep] = useState<StepKey>("code");
  /* How far a new code has got. Editing starts with every step open, since
     every answer already exists. */
  const [reached, setReached] = useState(editing ? STEPS.length - 1 : 0);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  /* The catalog itself, held client-side so each filter can narrow the next.
     ~100 products — small enough to filter in memory. Scoping offers only
     values that exist: free text that matched no product would save happily
     and then discount nothing. (product_type is absent on purpose — it is
     'FG' on every product, so it would divide nothing.) */
  const [catalog, setCatalog] = useState<Array<{ brand: string; collection: string; form: string }>>([]);
  const [catalogLoaded, setCatalogLoaded] = useState(false);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data } = await supabaseBrowser()
        .from("storefront_products")
        .select("brand, collection, product_form")
        .limit(5000);
      if (cancelled) return;
      const rows = ((data ?? []) as Record<string, unknown>[])
        .map((r) => ({
          brand: String(r.brand ?? "").trim(),
          collection: String(r.collection ?? "").trim(),
          form: String(r.product_form ?? "").trim(),
        }))
        .filter((r) => r.brand || r.collection || r.form);
      setCatalog(rows);
      // A failed or empty read must not count as "nothing matches" — that
      // would strip the saved product rule off a code being edited.
      setCatalogLoaded(rows.length > 0);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* Brand narrows collections, and both narrow product titles, so you only
     ever see choices that can match something. An empty level means "all". */
  const scopeOptions = useMemo(() => {
    const count = (rows: typeof catalog, key: "brand" | "collection" | "form") => {
      const m = new Map<string, number>();
      for (const r of rows) {
        const v = r[key];
        if (v) m.set(v, (m.get(v) ?? 0) + 1);
      }
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([value, n]) => ({ value, count: n }));
    };
    const byBrand = scopeBrands.length ? catalog.filter((r) => scopeBrands.includes(r.brand)) : catalog;
    const byCollection = scopeCollections.length
      ? byBrand.filter((r) => scopeCollections.includes(r.collection))
      : byBrand;
    return {
      brands: count(catalog, "brand"),
      collections: count(byBrand, "collection"),
      forms: count(byCollection, "form"),
      /** Products the current rule would actually hit. */
      matches: scopeForms.length ? byCollection.filter((r) => scopeForms.includes(r.form)).length : byCollection.length,
    };
  }, [catalog, scopeBrands, scopeCollections, scopeForms]);

  /* Drop selections a parent filter just invalidated — otherwise switching
     brand to NI could leave a Sassy-only collection silently selected, and the
     saved rule would match nothing. Waits for the catalog, or an edit would
     wipe its own saved scope before the options arrive. */
  useEffect(() => {
    if (!catalogLoaded) return;
    const validCollections = new Set(scopeOptions.collections.map((c) => c.value));
    setScopeCollections((prev) => {
      const next = prev.filter((c) => validCollections.has(c));
      return next.length === prev.length ? prev : next;
    });
    const validForms = new Set(scopeOptions.forms.map((f) => f.value));
    setScopeForms((prev) => {
      const next = prev.filter((f) => validForms.has(f));
      return next.length === prev.length ? prev : next;
    });
  }, [catalogLoaded, scopeOptions.collections, scopeOptions.forms]);

  const shippingOnly = kind === "free_shipping";
  const scoped = !shippingOnly && (scopeOn || kind === "free_item");
  const scopeHasMatchers = scopeBrands.length + scopeCollections.length + scopeForms.length > 0;

  /** Why a step can't be left yet, or null when it's fine. */
  function stepError(key: StepKey): string | null {
    switch (key) {
      case "code":
        if (!code.trim()) return uniqueCodes ? "Give the batch a name" : "Enter the code shoppers will type";
        if (!editing && uniqueCodes && Number(genCount) > 1000) return "Up to 1,000 codes at a time — you can generate more later";
        return null;
      case "discount":
        if (kind === "percent" || kind === "fixed") {
          if (!value || !(Number(value) > 0)) return "Enter an amount";
          if (kind === "percent" && Number(value) > 100) return "A percent can't be more than 100";
        }
        return null;
      case "products":
        if (shippingOnly) return null;
        /* A free-item code with no product scope would make the entire cart
           free — a hard block, not a warning. */
        if (kind === "free_item" && !scopeHasMatchers) return "Choose which products are free — otherwise the whole cart would be";
        if (scoped && !scopeHasMatchers) return "Pick at least one filter, or choose Whole order";
        if (scoped && catalogLoaded && scopeOptions.matches === 0) return "No products match — change the filters";
        return null;
      case "limits":
        // An end date before the start date is almost always a typo.
        if (startsAt && endsAt && endsAt < startsAt) return "The end date can't be before the start date";
        return null;
      case "review":
        return null;
    }
  }

  /** Steps in play — a shipping-only code has no products to choose. */
  const liveSteps = STEPS.filter((s) => !(s.key === "products" && shippingOnly));
  const stepIndex = liveSteps.findIndex((s) => s.key === step);
  const currentError = stepError(step);
  const firstBroken = liveSteps.find((s) => stepError(s.key));

  function go(key: StepKey) {
    setFormError(null);
    setStep(key);
    setReached((r) => Math.max(r, STEPS.findIndex((s) => s.key === key)));
  }
  function next() {
    if (currentError) return;
    const n = liveSteps[stepIndex + 1];
    if (n) go(n.key);
  }
  function back() {
    const p = liveSteps[stepIndex - 1];
    if (p) go(p.key);
  }

  /* Escape closes, and the page behind stops scrolling. Both are suppressed
     mid-save so a stray keypress can't strand a request. */
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [saving, onClose]);

  /* Reads the product rule back as a sentence. The levels combine with AND
     (Sassy AND holiday AND Body Butter), which is the opposite of how a flat
     list of chips reads — so spell it out. */
  const scopeSummary = (() => {
    if (!scopeHasMatchers) return "Nothing picked yet.";
    const bits: string[] = [];
    if (scopeBrands.length) bits.push(scopeBrands.join(" or "));
    if (scopeCollections.length) bits.push(scopeCollections.join(" or "));
    if (scopeForms.length) bits.push(scopeForms.join(" or "));
    const n = scopeOptions.matches;
    const cap = scopeMaxItems
      ? `, up to ${scopeMaxItems} item${scopeMaxItems === "1" ? "" : "s"} per order`
      : kind === "free_item"
        ? ", one per order"
        : "";
    return `${bits.join(" · ")} — ${n} product${n === 1 ? "" : "s"} qualify${cap}.`;
  })();

  const givesLabel = discountLabel({
    kind,
    value: Number(value) || 0,
    free_shipping: shippingOnly || freeShipping,
    scope_max_items: scopeMaxItems ? Number(scopeMaxItems) : null,
  });

  const limitBits = [
    minSubtotal ? `Orders of $${minSubtotal} or more` : null,
    startsAt && endsAt
      ? `${fmtDate(startOfDayIso(startsAt)!)} – ${fmtDate(startOfDayIso(endsAt)!)}`
      : startsAt
        ? `Starts ${fmtDate(startOfDayIso(startsAt)!)}`
        : endsAt
          ? `Ends ${fmtDate(startOfDayIso(endsAt)!)}`
          : null,
    perCustomerLimit ? `${perCustomerLimit} use${perCustomerLimit === "1" ? "" : "s"} per customer` : null,
  ].filter((b): b is string => !!b);

  async function submit() {
    if (firstBroken) {
      go(firstBroken.key);
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const payload = {
        code,
        brand,
        kind,
        // A free item is stored as 100 (% off the matching lines); the API
        // rejects a non-positive value on edit.
        value: kind === "free_item" ? 100 : Number(value),
        free_shipping: shippingOnly ? true : freeShipping,
        min_subtotal: minSubtotal ? Number(minSubtotal) : null,
        starts_at: startOfDayIso(startsAt),
        ends_at: endOfDayIso(endsAt),
        note: note || null,
        per_customer_limit: perCustomerLimit ? Number(perCustomerLimit) : null,
        unique_codes: uniqueCodes,
        scope_kind: scoped ? "include" : "all",
        scope: scoped ? { brands: scopeBrands, collections: scopeCollections, product_forms: scopeForms } : {},
        scope_max_items: scoped && scopeMaxItems ? Number(scopeMaxItems) : null,
      };

      const res = await fetch("/api/storefront-discounts", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify(editing ? { id: editing.id, ...payload } : payload),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        setFormError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      const saved = json.discount as Discount;

      // Brand-new unique-code batch → generate the requested codes immediately.
      if (!editing && uniqueCodes && Number(genCount) > 0) {
        const genRes = await fetch("/api/storefront-discounts/codes", {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(await authHeader()) },
          body: JSON.stringify({ discountId: saved.id, count: Number(genCount), prefix: saved.code }),
        });
        const gj = genRes.ok ? null : await genRes.json().catch(() => null);
        onSaved(saved, {
          reload: true,
          warning: genRes.ok ? undefined : (gj?.error ?? "Codes couldn't be generated — open the batch to retry."),
        });
      } else {
        onSaved(saved, { reload: false });
      }
    } catch (e) {
      setFormError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const title = editing ? `Edit ${editing.code}` : "New discount code";
  const onReview = step === "review";

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/30 p-4 sm:items-center"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="my-auto w-full max-w-2xl rounded-xl bg-surface shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="text-sm font-semibold text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-surface-muted hover:text-ink disabled:opacity-40"
          >
            <X size={16} />
          </button>
        </div>

        {/* Steps — a finished step is a link back to it. */}
        <ol className="flex items-center gap-1 overflow-x-auto border-b border-line px-5 py-2.5">
          {STEPS.map((s, i) => {
            const skipped = s.key === "products" && shippingOnly;
            const isCurrent = s.key === step;
            const open = !skipped && i <= reached;
            const done = open && !isCurrent && !stepError(s.key);
            return (
              <li key={s.key} className="flex shrink-0 items-center gap-1">
                {i > 0 ? <span className="h-px w-3 bg-line sm:w-5" /> : null}
                <button
                  type="button"
                  disabled={!open || saving}
                  onClick={() => go(s.key)}
                  aria-current={isCurrent ? "step" : undefined}
                  title={skipped ? "Not needed for a shipping-only code" : undefined}
                  className={clsx(
                    "flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-medium transition",
                    isCurrent
                      ? "bg-brand-50 text-brand-700"
                      : open
                        ? "text-ink-secondary hover:bg-surface-muted"
                        : "text-ink-subtle",
                    skipped && "line-through",
                  )}
                >
                  <span
                    className={clsx(
                      "flex h-4 w-4 items-center justify-center rounded-full text-[9px] font-semibold",
                      isCurrent
                        ? "bg-brand-700 text-white"
                        : done
                          ? "bg-positive-soft text-positive"
                          : "bg-surface-sunken text-ink-muted",
                    )}
                  >
                    {done ? <Check size={10} strokeWidth={3} /> : i + 1}
                  </span>
                  {s.label}
                </button>
              </li>
            );
          })}
        </ol>

        {/* Body — scrolls independently so the footer stays reachable. */}
        <div className="max-h-[62vh] min-h-[260px] overflow-y-auto px-5 py-5">
          {step === "code" ? (
            <div className="space-y-5">
              <Question
                title={uniqueCodes ? "What should the batch be called?" : "What should the code be?"}
                hint={
                  uniqueCodes
                    ? "It becomes the start of every one-time code."
                    : "What shoppers type at checkout."
                }
              >
                <input
                  autoFocus
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ""))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") next();
                  }}
                  placeholder={uniqueCodes ? "INFLUENCER" : "GLOWUP15"}
                  className={FIELD_CLS + " max-w-xs font-mono text-base uppercase tracking-wide"}
                />
              </Question>

              <Question title="Which store?">
                <div className="flex max-w-xs gap-1.5">
                  {(["Sassy", "NI", "both"] as const).map((b) => (
                    <button
                      key={b}
                      type="button"
                      onClick={() => setBrand(b)}
                      className={clsx(
                        "flex-1 rounded-lg border px-2 py-2 text-xs font-medium transition",
                        brand === b
                          ? "border-brand-700 bg-brand-700 text-white"
                          : "border-line bg-surface text-ink-muted hover:border-line-strong",
                      )}
                    >
                      {b === "both" ? "Both" : b}
                    </button>
                  ))}
                </div>
              </Question>

              {editing ? (
                <p className="text-xs text-ink-muted">
                  {editing.unique_codes
                    ? "A batch of single-use codes — generate more from its Codes button."
                    : "One code that everyone can use."}
                </p>
              ) : (
                <Question title="One code for everyone, or single-use codes?">
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Choice
                      selected={!uniqueCodes}
                      onClick={() => setUniqueCodes(false)}
                      title="One code"
                      desc="Everyone types the same code."
                    />
                    <Choice
                      selected={uniqueCodes}
                      onClick={() => setUniqueCodes(true)}
                      title="Single-use codes"
                      desc={`Each shopper gets their own, like ${code || "SAVE"}-7K2QX9.`}
                    />
                  </div>
                  {uniqueCodes ? (
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <label className="text-xs font-medium text-ink-secondary">How many to generate now</label>
                      <input
                        value={genCount}
                        onChange={(e) => setGenCount(e.target.value.replace(/[^\d]/g, ""))}
                        placeholder="100"
                        inputMode="numeric"
                        className="w-24 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm tabular-nums text-ink focus:border-brand-400 focus:outline-none"
                      />
                      <Pills options={["50", "100", "250", "500"]} value={genCount} onPick={setGenCount} />
                    </div>
                  ) : null}
                </Question>
              )}
            </div>
          ) : null}

          {step === "discount" ? (
            <div className="space-y-5">
              <Question title="What does it give?">
                <div className="grid gap-2 sm:grid-cols-2">
                  <Choice selected={kind === "percent"} onClick={() => setKind("percent")} title="% off" desc="A percentage off." />
                  <Choice selected={kind === "fixed"} onClick={() => setKind("fixed")} title="$ off" desc="A dollar amount off." />
                  <Choice
                    selected={kind === "free_item"}
                    onClick={() => setKind("free_item")}
                    title="Free item"
                    desc="A product you choose is free."
                  />
                  <Choice
                    selected={shippingOnly}
                    onClick={() => setKind("free_shipping")}
                    title="Free shipping only"
                    desc="Shipping is $0; prices don't change."
                  />
                </div>
              </Question>

              {kind === "percent" || kind === "fixed" ? (
                <Question title="How much off?">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-28">
                      {kind === "fixed" ? (
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted">$</span>
                      ) : null}
                      <input
                        autoFocus
                        value={value}
                        onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") next();
                        }}
                        placeholder={kind === "percent" ? "15" : "10.00"}
                        inputMode="decimal"
                        className={clsx(FIELD_CLS, "tabular-nums", kind === "fixed" ? "pl-6" : "pr-7")}
                      />
                      {kind === "percent" ? (
                        <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted">%</span>
                      ) : null}
                    </div>
                    <Pills
                      options={QUICK_AMOUNTS[kind]}
                      value={value}
                      onPick={setValue}
                      format={(v) => (kind === "percent" ? `${v}%` : `$${v}`)}
                    />
                  </div>
                </Question>
              ) : null}

              {!shippingOnly ? (
                <label
                  className={clsx(
                    "flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2.5",
                    freeShipping ? "border-brand-300 bg-brand-50/40" : "border-line",
                  )}
                >
                  <input
                    type="checkbox"
                    checked={freeShipping}
                    onChange={(e) => setFreeShipping(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-line-strong accent-brand-700"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-medium text-ink">Add free shipping too</span>
                    <span className="block text-[11px] text-ink-muted">Shipping is $0 on top of this discount.</span>
                  </span>
                </label>
              ) : null}
            </div>
          ) : null}

          {step === "products" ? (
            <div className="space-y-4">
              <Question
                title={kind === "free_item" ? "Which product is free?" : "Whole order or certain products?"}
              >
                {kind !== "free_item" ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Choice
                      selected={!scopeOn}
                      onClick={() => setScopeOn(false)}
                      title="Whole order"
                      desc="Everything in the cart."
                    />
                    <Choice
                      selected={scopeOn}
                      onClick={() => setScopeOn(true)}
                      title="Certain products"
                      desc="Only items that match."
                    />
                  </div>
                ) : null}
              </Question>

              {scoped ? (
                <div className="space-y-3 rounded-lg border border-brand-200 bg-brand-50/40 px-3 py-3">
                  {/* Widest to narrowest, and each one narrows the next:
                      pick Sassy and only Sassy collections remain. */}
                  <ScopeFacet step={1} label="Brand" hint="All brands" options={scopeOptions.brands} selected={scopeBrands} onChange={setScopeBrands} />
                  <ScopeFacet step={2} label="Collection" hint="All collections" options={scopeOptions.collections} selected={scopeCollections} onChange={setScopeCollections} />
                  <ScopeFacet step={3} label="Product title" hint="All products" options={scopeOptions.forms} selected={scopeForms} onChange={setScopeForms} />

                  <div className="flex flex-wrap items-center gap-2 border-t border-brand-200 pt-3">
                    <label className="text-[11px] font-medium text-ink-secondary">Apply to at most</label>
                    <input
                      value={scopeMaxItems}
                      onChange={(e) => setScopeMaxItems(e.target.value.replace(/[^\d]/g, ""))}
                      placeholder={kind === "free_item" ? "1" : "All matching"}
                      inputMode="numeric"
                      className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs tabular-nums text-ink focus:border-brand-400 focus:outline-none"
                    />
                    <span className="text-[11px] text-ink-muted">
                      matching item{scopeMaxItems === "1" ? "" : "s"} in the cart
                    </span>
                  </div>

                  <p className="text-[11px] text-ink-secondary">{scopeSummary}</p>

                  {/* The scope is meaningless until the storefront reads the
                      v2 view, so say so where the decision is made. */}
                  <div className="flex items-start gap-2 rounded-lg border border-warning/20 bg-warning-soft px-2.5 py-2 text-[11px] text-warning">
                    <AlertTriangle size={12} className="mt-px shrink-0" />
                    <span>
                      Product-limited codes only work on a storefront whose checkout has the product update. On an
                      older checkout the code reads as invalid, so check before promoting it.
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {step === "limits" ? (
            <div className="space-y-4">
              <Question title="Any limits?" hint="All optional. Leave everything blank for an always-on code.">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Minimum order">
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-muted">$</span>
                      <input
                        value={minSubtotal}
                        onChange={(e) => setMinSubtotal(e.target.value.replace(/[^\d.]/g, ""))}
                        placeholder="No minimum"
                        inputMode="decimal"
                        className={FIELD_CLS + " pl-6 tabular-nums"}
                      />
                    </div>
                  </Field>
                  <Field label="Uses per customer">
                    <input
                      value={perCustomerLimit}
                      onChange={(e) => setPerCustomerLimit(e.target.value.replace(/[^\d]/g, ""))}
                      placeholder="Unlimited"
                      inputMode="numeric"
                      className={FIELD_CLS + " tabular-nums"}
                    />
                  </Field>
                  <Field label="Starts">
                    <input type="date" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={FIELD_CLS} />
                  </Field>
                  <Field label="Ends">
                    <input
                      type="date"
                      value={endsAt}
                      min={startsAt || undefined}
                      onChange={(e) => setEndsAt(e.target.value)}
                      className={FIELD_CLS}
                    />
                  </Field>
                  <div className="sm:col-span-2">
                    <Field label="Internal note">
                      <input
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="newsletter welcome offer"
                        className={FIELD_CLS}
                      />
                    </Field>
                  </div>
                </div>
              </Question>
              <p className="text-[11px] text-ink-subtle">
                Dates follow your local day — a start applies from midnight, an end lasts through the whole day.
              </p>
            </div>
          ) : null}

          {onReview ? (
            <div className="space-y-4">
              <Question title={editing ? "Save these changes?" : "Create this code?"}>
                <dl className="divide-y divide-line rounded-lg border border-line">
                  <ReviewRow label="Code" onEdit={() => go("code")}>
                    <code className="rounded-md bg-brand-700 px-2 py-0.5 font-mono text-xs font-semibold tracking-wide text-white">
                      {code || "—"}
                    </code>
                    <span className="ml-2 text-ink-secondary">{BRAND_LABEL[brand]}</span>
                    <span className="mt-0.5 block text-[11px] text-ink-muted">
                      {uniqueCodes
                        ? editing
                          ? "Single-use codes"
                          : Number(genCount) > 0
                            ? `Single-use codes — ${Number(genCount).toLocaleString()} generated now`
                            : "Single-use codes — none generated yet"
                        : "One code for everyone"}
                    </span>
                  </ReviewRow>
                  <ReviewRow label="Gives" onEdit={() => go("discount")}>
                    {givesLabel}
                  </ReviewRow>
                  {!shippingOnly ? (
                    <ReviewRow label="Applies to" onEdit={() => go("products")}>
                      {scoped ? scopeSummary : "Whole order"}
                    </ReviewRow>
                  ) : null}
                  <ReviewRow label="Limits" onEdit={() => go("limits")}>
                    {limitBits.length ? limitBits.join(" · ") : "No limits — always on"}
                    {note ? <span className="mt-0.5 block text-[11px] text-ink-muted">Note: {note}</span> : null}
                  </ReviewRow>
                </dl>
              </Question>

              {firstBroken ? (
                <p className="flex items-start gap-2 text-xs text-warning">
                  <AlertTriangle size={13} className="mt-px shrink-0" />
                  {stepError(firstBroken.key)}.
                </p>
              ) : !editing ? (
                <p className="text-xs text-ink-muted">
                  {startsAt && startOfDayIso(startsAt)! > new Date().toISOString()
                    ? `It will start working at checkout on ${fmtDate(startOfDayIso(startsAt)!)}.`
                    : "It works at checkout as soon as you create it."}
                </p>
              ) : null}
            </div>
          ) : null}

          {formError ? (
            <div className="mt-4 flex items-start gap-2 rounded-lg border border-critical/20 bg-critical-soft px-3 py-2 text-xs text-critical">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              {formError}
            </div>
          ) : null}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-line px-5 py-3">
          {stepIndex > 0 ? (
            <button
              type="button"
              onClick={back}
              disabled={saving}
              className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition hover:bg-surface-muted disabled:opacity-40"
            >
              <ChevronLeft size={14} /> Back
            </button>
          ) : (
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition hover:bg-surface-muted disabled:opacity-40"
            >
              Cancel
            </button>
          )}

          <div className="flex items-center gap-3">
            {!onReview && currentError ? (
              <span className="hidden text-xs text-ink-muted sm:inline">{currentError}</span>
            ) : null}
            {/* Editing: every answer exists already, so saving is one click
                from any step rather than a walk to the end. */}
            {editing && !onReview ? (
              <button
                type="button"
                onClick={submit}
                disabled={saving || !!firstBroken}
                title={firstBroken ? (stepError(firstBroken.key) ?? undefined) : undefined}
                className="rounded-lg border border-line px-3 py-2 text-sm font-medium text-ink-secondary transition hover:border-line-strong disabled:cursor-not-allowed disabled:opacity-40"
              >
                Save changes
              </button>
            ) : null}
            {onReview ? (
              <button
                type="button"
                onClick={submit}
                disabled={saving || !!firstBroken}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? <Loader2 size={13} className="animate-spin" /> : null}
                {editing ? "Save changes" : uniqueCodes ? "Create batch" : "Create code"}
              </button>
            ) : (
              <button
                type="button"
                onClick={next}
                disabled={!!currentError || saving}
                title={currentError ?? undefined}
                className="inline-flex items-center gap-1 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Next <ChevronRight size={14} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** One question: a plain-words title, an optional hint, then the answer. */
function Question({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-sm font-semibold text-ink">{title}</div>
      {hint ? <p className="mt-0.5 text-xs text-ink-muted">{hint}</p> : null}
      <div className="mt-2.5">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-medium text-ink-secondary">{label}</span>
      {children}
    </label>
  );
}

/** A pick-one card. */
function Choice({
  selected,
  onClick,
  title,
  desc,
}: {
  selected: boolean;
  onClick: () => void;
  title: string;
  desc: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onClick}
      className={clsx(
        "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition",
        selected ? "border-brand-700 bg-brand-50/60" : "border-line bg-surface hover:border-line-strong",
      )}
    >
      <span
        className={clsx(
          "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border",
          selected ? "border-brand-700 bg-brand-700 text-white" : "border-line-strong",
        )}
      >
        {selected ? <Check size={10} strokeWidth={3} /> : null}
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{title}</span>
        <span className="block text-[11px] text-ink-muted">{desc}</span>
      </span>
    </button>
  );
}

/** Common answers, one click each — the same ones Sage offers. */
function Pills({
  options,
  value,
  onPick,
  format = (v) => v,
}: {
  options: string[];
  value: string;
  onPick: (v: string) => void;
  format?: (v: string) => string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o}
          type="button"
          onClick={() => onPick(o)}
          className={clsx(
            "rounded-full border px-2.5 py-1 text-xs tabular-nums transition",
            value === o
              ? "border-brand-700 bg-brand-50 text-brand-700"
              : "border-line bg-surface text-ink-secondary hover:border-brand-700/40 hover:text-brand-700",
          )}
        >
          {format(o)}
        </button>
      ))}
    </div>
  );
}

function ReviewRow({ label, onEdit, children }: { label: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3 px-3 py-2.5">
      <dt className="w-20 shrink-0 pt-0.5 text-[11px] font-medium uppercase tracking-wide text-ink-subtle">{label}</dt>
      <dd className="min-w-0 flex-1 text-sm text-ink">{children}</dd>
      <button type="button" onClick={onEdit} className="shrink-0 text-xs font-medium text-brand-700 hover:underline">
        Change
      </button>
    </div>
  );
}

/**
 * One facet of a product scope: a searchable checkbox list over real catalog
 * values. Deliberately not free text — a typed "hand creme" that matches no
 * product_type would save happily and then discount nothing.
 */
function ScopeFacet({
  step,
  label,
  hint,
  options,
  selected,
  onChange,
}: {
  step: number;
  label: string;
  hint?: string;
  options: Array<{ value: string; count: number }>;
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const shown = q.trim()
    ? options.filter((o) => o.value.toLowerCase().includes(q.trim().toLowerCase()))
    : options;

  function toggle(v: string) {
    onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v]);
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 text-left"
      >
        <span className="flex items-center gap-1.5 text-[11px] font-medium text-ink-secondary">
          <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-surface-sunken text-[9px] font-semibold text-ink-muted">
            {step}
          </span>
          {label}
          {selected.length > 0 ? (
            <span className="rounded-full bg-brand-700 px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {selected.length}
            </span>
          ) : hint ? (
            <span className="font-normal text-ink-subtle">{hint}</span>
          ) : null}
        </span>
        <ChevronDown
          size={13}
          className={clsx("shrink-0 text-ink-subtle transition-transform", open && "rotate-180")}
        />
      </button>

      {selected.length > 0 && !open ? (
        <div className="mt-1 flex flex-wrap gap-1">
          {selected.map((s) => (
            <span
              key={s}
              className="rounded-full border border-line bg-surface px-1.5 py-0.5 text-[10px] text-ink-secondary"
            >
              {s}
            </span>
          ))}
        </div>
      ) : null}

      {open ? (
        <div className="mt-1.5 rounded-lg border border-line bg-surface">
          {options.length > 8 ? (
            <div className="border-b border-line p-1.5">
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={`Search ${label.toLowerCase()}…`}
                className="w-full rounded-md border border-line px-2 py-1 text-xs focus:border-brand-400 focus:outline-none"
              />
            </div>
          ) : null}
          <div className="max-h-40 overflow-y-auto p-1">
            {shown.length === 0 ? (
              <p className="px-2 py-3 text-center text-[11px] text-ink-subtle">
                {options.length === 0 ? "Nothing in the catalog yet" : "No matches"}
              </p>
            ) : (
              shown.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => toggle(o.value)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-ink-secondary hover:bg-surface-muted"
                >
                  <span
                    className={clsx(
                      "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
                      selected.includes(o.value)
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-line-strong",
                    )}
                  >
                    {selected.includes(o.value) ? <Check size={9} strokeWidth={3} /> : null}
                  </span>
                  <span className="min-w-0 flex-1 truncate">{o.value}</span>
                  {/* How many products sit behind this choice, after the
                      filters above it. */}
                  <span className="shrink-0 tabular-nums text-[10px] text-ink-subtle">
                    {o.count}
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

