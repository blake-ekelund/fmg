"use client";

import { useMemo, useState } from "react";
import { Loader2, Plus, X } from "lucide-react";
import { slugify, typeKey, typeLabel, type BundleBrand, type BundleProductOption, type Bundle } from "@/lib/bundles";
import { isComplete, scentChoices, scentLabels, scentOf, setTypes, type BundleSet } from "@/lib/bundleSets";
import { FIELD_CLS } from "../discounts/shared";
import { Dialog, bundleApi, btnLine, btnPrimary, errorText, labelCls } from "./shared";

/** The scents a set's products come in, to tick. */
function ScentPicker({
  types,
  products,
  bundles,
  taken,
  chosen,
  onChange,
}: {
  types: string[];
  products: BundleProductOption[];
  bundles: Bundle[];
  /** Scents the set already has, as products carry them. */
  taken: string[];
  chosen: string[];
  onChange: (scents: string[]) => void;
}) {
  const labels = scentLabels(bundles, products);
  const choices = scentChoices(types, products, labels).filter((c) => !taken.includes(c.fragrance));
  const ready = choices.filter(isComplete);
  const short = choices.filter((c) => !isComplete(c));
  if (!types.length) return <p className="text-sm text-ink-muted">Choose the products first.</p>;
  if (!ready.length) return <p className="text-sm text-ink-muted">{taken.length ? "Every scent that comes in all of these products is already in the set." : "No scent comes in all of these products."}</p>;
  return (
    <>
      <div className="mb-2 flex gap-3 text-xs">
        <button type="button" className="underline underline-offset-2 hover:text-ink" onClick={() => onChange(ready.map((c) => c.fragrance))}>
          Choose all {ready.length}
        </button>
        {chosen.length ? (
          <button type="button" className="underline underline-offset-2 hover:text-ink" onClick={() => onChange([])}>
            Clear
          </button>
        ) : null}
      </div>
      <ul className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2">
        {ready.map((c) => (
          <li key={c.slug}>
            <label className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink hover:bg-brand-50/80">
              <input
                type="checkbox"
                checked={chosen.includes(c.fragrance)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, c.fragrance] : chosen.filter((f) => f !== c.fragrance))}
              />
              {c.label}
            </label>
          </li>
        ))}
      </ul>
      {short.length ? (
        <p className="mt-2 text-xs text-ink-muted">
          Not every product: {short.map((c) => `${c.label} (no ${types.filter((_, i) => !c.products[i]).map(typeLabel).join(", ")})`).join("; ")}.
        </p>
      ) : null}
    </>
  );
}

/** A new set: its products, its scents, and a draft made for each. */
export function NewSetDialog({
  products,
  bundles,
  onDone,
  onClose,
}: {
  products: BundleProductOption[];
  bundles: Bundle[];
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const brand: BundleBrand = "NI";
  const [name, setName] = useState("");
  const [types, setTypesChosen] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<number[]>([]);
  const [adding, setAdding] = useState("");
  const [pct, setPct] = useState("10");
  const [scents, setScents] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const here = useMemo(() => products.filter((p) => p.brand === brand), [products]);
  const allTypes = useMemo(() => {
    const seen = new Map<string, { label: string; scents: Set<string> }>();
    for (const p of here) {
      if (!p.fragrance) continue;
      const t = seen.get(typeKey(p.form)) ?? { label: typeLabel(p.form), scents: new Set<string>() };
      t.scents.add(p.fragrance);
      seen.set(typeKey(p.form), t);
    }
    return [...seen.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [here]);

  async function create() {
    setBusy(true);
    setError(null);
    try {
      const r = await bundleApi<{ made: string[] }>("/sets", "POST", {
        brand,
        name,
        short_name: name,
        types,
        quantities,
        scents,
        percent_off: pct,
      });
      onDone(`Made ${name} in ${r.made.length} ${r.made.length === 1 ? "scent" : "scents"}, as drafts.`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Dialog title="New set" wide onClose={onClose}>
      <div className="space-y-5">
        <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
          <div>
            <label className={labelCls} htmlFor="set-name">Name</label>
            <input id="set-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Shower Duo" className={FIELD_CLS} />
            {name.trim() ? (
              <p className="mt-1.5 text-xs text-ink-muted">
                Scents read &ldquo;Lavender Ylang {name.trim()}&rdquo;, at /bundles/{slugify(name)}-lavender-ylang.
              </p>
            ) : null}
          </div>
          <div>
            <label className={labelCls} htmlFor="set-pct">Percent off</label>
            <input id="set-pct" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value.replace(/[^0-9.]/g, ""))} className={FIELD_CLS} />
          </div>
        </div>

        <div>
          <p className={labelCls}>Products in the set</p>
          {types.length ? (
            <ul className="mb-2 divide-y divide-brand-900/8 rounded-lg border border-brand-900/8">
              {types.map((t, i) => (
                <li key={t} className="flex items-center gap-3 px-3 py-2 text-sm text-ink">
                  <span className="flex-1">{t}</span>
                  <label className="flex items-center gap-1.5 text-xs text-ink-muted">
                    Qty
                    <input
                      type="number"
                      min={1}
                      max={24}
                      value={quantities[i] ?? 1}
                      onChange={(e) =>
                        setQuantities(types.map((_, k) => (k === i ? Math.max(1, Math.min(24, Math.floor(Number(e.target.value) || 1))) : (quantities[k] ?? 1))))
                      }
                      className="w-14 rounded-lg border border-brand-900/8 bg-white/75 px-2 py-1 text-sm text-ink"
                    />
                  </label>
                  <button
                    type="button"
                    aria-label={`Remove ${t}`}
                    onClick={() => {
                      setTypesChosen(types.filter((x) => x !== t));
                      setQuantities(quantities.filter((_, k) => k !== i));
                      setScents([]);
                    }}
                    className="rounded p-1 text-ink-subtle hover:bg-red-50 hover:text-red-700"
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex gap-2">
            <select aria-label="Product type" value={adding} onChange={(e) => setAdding(e.target.value)} className={FIELD_CLS}>
              <option value="">Choose a product…</option>
              {allTypes
                .filter((t) => !types.some((x) => typeKey(x) === typeKey(t.label)))
                .map((t) => (
                  <option key={t.label} value={t.label}>
                    {t.label} ({t.scents.size} {t.scents.size === 1 ? "scent" : "scents"})
                  </option>
                ))}
            </select>
            <button
              type="button"
              className={btnLine}
              disabled={!adding}
              onClick={() => {
                setTypesChosen([...types, adding]);
                setQuantities([...types.map((_, i) => quantities[i] ?? 1), 1]);
                setAdding("");
                setScents([]);
              }}
            >
              <Plus size={14} /> Add
            </button>
          </div>
        </div>

        <div>
          <p className={labelCls}>Scents</p>
          <ScentPicker types={types} products={here} bundles={bundles} taken={[]} chosen={scents} onChange={setScents} />
        </div>

        {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnLine} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !name.trim() || !types.length || !scents.length} onClick={create}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null}
            {scents.length ? `Make ${scents.length} ${scents.length === 1 ? "draft" : "drafts"}` : "Make drafts"}
          </button>
        </div>
      </div>
    </Dialog>
  );
}

/** More scents of a set there already is. */
export function AddScentDialog({
  set,
  bundles,
  products,
  onDone,
  onClose,
}: {
  set: BundleSet;
  bundles: Bundle[];
  products: BundleProductOption[];
  onDone: (message: string) => void;
  onClose: () => void;
}) {
  const here = useMemo(() => products.filter((p) => p.brand === set.brand), [products, set.brand]);
  const members = useMemo(() => bundles.filter((b) => b.set_id === set.id), [bundles, set.id]);
  const types = useMemo(() => (members[0] ? setTypes(members[0], here).types : []), [members, here]);
  const [scents, setScents] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const r = await bundleApi<{ made: string[] }>("/sets", "POST", { set_id: set.id, scents });
      onDone(`Added ${r.made.join(", ")} to ${set.name}, as ${r.made.length === 1 ? "a draft" : "drafts"}.`);
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Add a scent to ${set.name}`} onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-ink-muted">
          Each one starts as a draft with {types.map(typeLabel).join(" + ") || "the set's products"} and the settings the set shares.
        </p>
        <ScentPicker
          types={types}
          products={here}
          bundles={bundles}
          taken={members.flatMap((b) => scentOf(b, here) ?? [])}
          chosen={scents}
          onChange={setScents}
        />
        {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnLine} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className={btnPrimary} disabled={busy || !scents.length} onClick={add}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} Add
          </button>
        </div>
      </div>
    </Dialog>
  );
}
