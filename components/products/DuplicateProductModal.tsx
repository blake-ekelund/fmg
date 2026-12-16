"use client";

/* ════════════════════════════════════════════════════════════
   "Duplicate" on a product page: every detail of the product in a
   form, to change before a new product is made from it. What the
   form shows is exactly what is saved. The UPC is never carried
   over, and the new product starts unpublished.
   ════════════════════════════════════════════════════════════ */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Copy, Loader2, X } from "lucide-react";

import { supabase } from "@/lib/supabaseClient";
import RichTextField from "./RichTextField";

type Values = Record<string, string>;
type FieldSpec = { key: string; label: string; placeholder?: string; inputMode?: "decimal" | "numeric"; hint?: string };

const DETAILS: FieldSpec[] = [
  { key: "fragrance", label: "Fragrance" },
  { key: "size", label: "Size" },
  { key: "collection", label: "Collection" },
  { key: "part_type", label: "Type" },
  { key: "subtitle", label: "Subtitle" },
  { key: "infused_with", label: "Infused with" },
];
const NUMBERS: FieldSpec[] = [
  { key: "msrp", label: "Retail price ($)", inputMode: "decimal" },
  { key: "wholesale_price", label: "Wholesale price ($)", inputMode: "decimal" },
  { key: "case_pack", label: "Case pack", inputMode: "numeric" },
  { key: "moq", label: "Min. order", inputMode: "numeric" },
  { key: "weight_oz", label: "Weight (oz)", inputMode: "decimal" },
  { key: "lead_time_months", label: "Lead time (months)", inputMode: "decimal" },
];
const NOTES: FieldSpec[] = [
  { key: "note_top", label: "Top notes" },
  { key: "note_mid", label: "Mid notes" },
  { key: "note_dry", label: "Dry notes" },
];
const COPY: { key: string; label: string; rows: number }[] = [
  { key: "short_description", label: "Short description", rows: 2 },
  { key: "long_description", label: "Long description", rows: 4 },
  { key: "benefits", label: "Benefits", rows: 4 },
  { key: "ingredients_text", label: "Ingredients", rows: 3 },
  { key: "how_to_use", label: "How to use", rows: 2 },
  { key: "retailer_notes", label: "Retailer notes (internal)", rows: 2 },
];

const inputClass =
  "w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500/25";

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Mount it to open it, unmount it to close it. */
export default function DuplicateProductModal({ from, fromName, onClose }: { from: string; fromName: string; onClose: () => void }) {
  const router = useRouter();
  const [values, setValues] = useState<Values | null>(null);
  const [original, setOriginal] = useState<Values>({});
  const [copyPhotos, setCopyPhotos] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`/api/products/duplicate?part=${encodeURIComponent(from)}`, { headers: await authHeader() });
        const json = (await res.json().catch(() => null)) as { values?: Values; error?: string } | null;
        if (cancelled) return;
        if (!res.ok || !json?.values) throw new Error(json?.error ?? "The product couldn't be read. Close this and try again.");
        setOriginal(json.values);
        setValues(json.values);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "The product couldn't be read. Close this and try again.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [from]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const set = (key: string, v: string) => setValues((cur) => (cur ? { ...cur, [key]: v } : cur));

  async function submit() {
    if (!values || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/products/duplicate", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ from, values, copyPhotos }),
      });
      const json = (await res.json().catch(() => null)) as { part?: string; error?: string } | null;
      if (!res.ok || !json?.part) throw new Error(json?.error ?? "The product wasn't created. Please try again.");
      router.push(`/products/${encodeURIComponent(json.part)}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The product wasn't created. Please try again.");
      setSaving(false);
    }
  }

  const field = (f: FieldSpec) => (
    <label key={f.key} className="block">
      <span className="mb-1 block text-xs font-medium text-gray-600">{f.label}</span>
      <input
        value={values?.[f.key] ?? ""}
        onChange={(e) => set(f.key, e.target.value)}
        placeholder={f.placeholder}
        inputMode={f.inputMode}
        className={inputClass}
      />
      {f.hint ? <span className="mt-1 block text-[11px] text-gray-400">{f.hint}</span> : null}
    </label>
  );

  const newScent = !!values && !!original.fragrance && (values.fragrance ?? "").trim().toLowerCase() !== original.fragrance.trim().toLowerCase();
  const ready = !!values?.part?.trim() && !!values.product_form?.trim() && (values.brand !== "Sassy" || !!values.product_name?.trim());

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={saving ? undefined : onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="duplicate-title" className="relative flex max-h-full w-full max-w-3xl flex-col rounded-2xl border border-gray-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-gray-100 px-6 py-4">
          <div className="min-w-0">
            <h2 id="duplicate-title" className="text-base font-semibold text-gray-900">
              Duplicate product
            </h2>
            <p className="mt-0.5 truncate text-xs text-gray-500">
              Copy of <span className="font-mono">{from}</span> {fromName}. Change anything before you create it.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="rounded-full p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-6 overflow-y-auto px-6 py-5">
          {!values ? (
            error ? null : (
              <div className="flex items-center gap-2 py-10 text-sm text-gray-500">
                <Loader2 size={14} className="animate-spin" /> Reading the product…
              </div>
            )
          ) : (
            <>
              <section className="grid gap-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-gray-600">New part number</span>
                  <input autoFocus value={values.part ?? ""} onChange={(e) => set("part", e.target.value)} placeholder="e.g. 102-00-03" className={`${inputClass} font-mono`} />
                </label>
                {field({ key: "barcode", label: "UPC", placeholder: "12 digits", inputMode: "numeric", hint: "Not copied: every product needs its own. You can add it later." })}
                {values.brand === "Sassy" ? field({ key: "product_name", label: "Product name" }) : null}
                {field({ key: "product_form", label: "Form / format" })}
              </section>

              <section>
                <div className="grid gap-4 sm:grid-cols-3">{DETAILS.map(field)}</div>
                {newScent ? (
                  <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    <AlertTriangle size={13} className="mt-0.5 shrink-0" />
                    <span>The collection, fragrance notes, descriptions and ingredients below are still for {original.fragrance}. Update them for the new scent.</span>
                  </div>
                ) : null}
              </section>

              <section className="grid gap-4 sm:grid-cols-3">{NUMBERS.map(field)}</section>
              <section className="grid gap-4 sm:grid-cols-3">{NOTES.map(field)}</section>
              <section className="space-y-4">
                {COPY.map((c) => (
                  <RichTextField key={c.key} label={c.label} rows={c.rows} value={values[c.key] ?? ""} onChange={(v) => set(c.key, v)} />
                ))}
              </section>

              <label className="flex items-start gap-2 text-sm text-gray-700">
                <input type="checkbox" checked={copyPhotos} onChange={(e) => setCopyPhotos(e.target.checked)} className="mt-1" />
                <span>
                  Copy the photos too
                  <span className="block text-xs text-gray-500">Leave this off if the packaging is new. Shared scent photos are added either way.</span>
                </span>
              </label>
            </>
          )}
        </div>

        <div className="border-t border-gray-100 px-6 py-3">
          {error ? (
            <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-gray-500">Starts unpublished. Stock, cost and sales history aren&apos;t copied.</p>
            <div className="flex shrink-0 gap-2">
              <button type="button" onClick={onClose} disabled={saving} className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-100">
                Cancel
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={!ready || saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />}
                {saving ? "Creating…" : "Create product"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
