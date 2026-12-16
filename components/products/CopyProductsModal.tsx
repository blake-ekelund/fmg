"use client";

/* Copy one or many products as they are: each needs only its new SKU and,
   if there is one, its new UPC. To change other details on the way, the
   single-product form (DuplicateProductModal) is one click away. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Copy, Loader2, X } from "lucide-react";
import { callJson } from "./productApi";

type Row = { from: string; name: string; part: string; upc: string; done?: boolean; error?: string };
const BOX =
  "rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-mono placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500/25 disabled:bg-gray-50 disabled:text-gray-500";

export default function CopyProductsModal({
  products,
  onClose,
  onCreated,
  onMoreDetails,
}: {
  products: { part: string; name: string }[];
  onClose: () => void;
  onCreated: () => void;
  /** One product only: open the full form instead. */
  onMoreDetails?: () => void;
}) {
  const [rows, setRows] = useState<Row[]>(products.map((p) => ({ from: p.part, name: p.name, part: "", upc: "" })));
  const [find, setFind] = useState(products[0]?.part.split("-").slice(0, 2).join("-") ?? "");
  const [swap, setSwap] = useState("");
  const [copyPhotos, setCopyPhotos] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  const many = products.length > 1;
  const open = rows.filter((r) => !r.done);
  const ready = open.filter((r) => r.part.trim());
  const set = (i: number, patch: Partial<Row>) => setRows((cur) => cur.map((r, n) => (n === i ? { ...r, error: undefined, ...patch } : r)));

  function fillIn() {
    const from = find.trim();
    setRows((cur) => cur.map((r) => (!r.done && r.from.toUpperCase().startsWith(from.toUpperCase()) ? { ...r, error: undefined, part: swap.trim() + r.from.slice(from.length) } : r)));
  }

  /** A column pasted from Excel fills the rows below. */
  const paste = (i: number, key: "part" | "upc") => (e: React.ClipboardEvent) => {
    const lines = e.clipboardData.getData("text").trim().split(/\r?\n/);
    if (lines.length < 2) return;
    e.preventDefault();
    setRows((cur) => cur.map((r, n) => (n >= i && n - i < lines.length && !r.done ? { ...r, error: undefined, [key]: lines[n - i].split("\t")[0].trim() } : r)));
  };

  async function submit() {
    setSaving(true);
    setError(null);
    try {
      const { results } = await callJson<{ results: { from: string; part: string; ok: boolean; error?: string }[] }>("/api/products/duplicate", {
        pairs: ready.map((r) => ({ from: r.from, part: r.part, upc: r.upc })),
        copyPhotos,
      });
      const by = new Map(results.map((r) => [r.from, r]));
      setRows((cur) => cur.map((r) => (r.done || !by.has(r.from) ? r : { ...r, done: by.get(r.from)!.ok, error: by.get(r.from)!.error })));
      if (results.some((r) => r.ok)) onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Nothing was copied. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={saving ? undefined : onClose} />
      <div role="dialog" aria-modal="true" aria-labelledby="copy-title" className="relative flex max-h-full w-full max-w-3xl flex-col rounded-2xl border border-gray-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-gray-100 px-6 py-4">
          <div>
            <h2 id="copy-title" className="text-base font-semibold text-gray-900">
              {many ? `Copy ${products.length} products` : "Copy product"}
            </h2>
            <p className="mt-0.5 text-xs text-gray-500">Each copy needs its own SKU and UPC. Everything else comes across.</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Close" className="rounded-full p-1 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-6 py-5">
          {many && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
              Change the start of each SKU from
              <input value={find} onChange={(e) => setFind(e.target.value)} aria-label="Start of the old SKUs" className={`${BOX} w-28`} />
              to
              <input value={swap} onChange={(e) => setSwap(e.target.value)} aria-label="Start of the new SKUs" placeholder="102-00" className={`${BOX} w-28`} />
              <button
                type="button"
                disabled={!find.trim() || !swap.trim() || saving}
                onClick={fillIn}
                className="rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-40"
              >
                Fill in
              </button>
            </div>
          )}
          <table className="w-full table-fixed text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500">
                <th className="w-[40%] pb-1.5 font-semibold">Copying</th>
                <th className="pb-1.5 pl-2 font-semibold">New SKU</th>
                <th className="pb-1.5 pl-2 font-semibold">New UPC</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={r.from} className="border-t border-gray-100 align-top">
                  <td className="py-2 pr-2">
                    <div className="font-mono text-xs text-gray-500">{r.from}</div>
                    <div className="truncate text-sm text-gray-900" title={r.name}>
                      {r.name}
                    </div>
                  </td>
                  <td className="py-2 pl-2" colSpan={r.done ? 2 : 1}>
                    {r.done ? (
                      <span className="inline-flex items-center gap-1.5 text-sm text-emerald-700">
                        <Check size={14} /> Created{" "}
                        <Link href={`/products/${encodeURIComponent(r.part.trim())}`} className="font-mono font-medium underline">
                          {r.part.trim()}
                        </Link>
                      </span>
                    ) : (
                      <>
                        <input
                          autoFocus={i === 0}
                          value={r.part}
                          disabled={saving}
                          onChange={(e) => set(i, { part: e.target.value })}
                          onPaste={paste(i, "part")}
                          aria-label={`New SKU for the copy of ${r.from}`}
                          placeholder="e.g. 102-00-03"
                          className={`${BOX} w-full`}
                        />
                        {r.error && <p className="mt-1 text-xs text-red-700">{r.error}</p>}
                      </>
                    )}
                  </td>
                  {!r.done && (
                    <td className="py-2 pl-2">
                      <input
                        value={r.upc}
                        disabled={saving}
                        inputMode="numeric"
                        onChange={(e) => set(i, { upc: e.target.value })}
                        onPaste={paste(i, "upc")}
                        aria-label={`New UPC for the copy of ${r.from}`}
                        placeholder="12 digits"
                        className={`${BOX} w-full`}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {ready.some((r) => !r.upc.trim()) && (
            <p className="flex items-start gap-1.5 text-xs text-amber-800">
              <AlertTriangle size={12} className="mt-0.5 shrink-0" /> A copy without a UPC is created without one. You can add it later on its page.
            </p>
          )}
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={copyPhotos} disabled={saving} onChange={(e) => setCopyPhotos(e.target.checked)} className="mt-1" />
            <span>
              Copy the photos too
              <span className="block text-xs text-gray-500">Leave this off if the packaging is new. Shared scent photos are added either way.</span>
            </span>
          </label>
          {!many && onMoreDetails && !rows[0].done && (
            <button type="button" onClick={onMoreDetails} disabled={saving} className="text-sm font-medium text-gray-700 underline hover:text-gray-900">
              Change other details first
            </button>
          )}
          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-6 py-3">
          <p className="text-xs text-gray-500">Copies start unpublished. Stock, cost and sales history aren&apos;t copied.</p>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={onClose} disabled={saving} className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition hover:bg-gray-100">
              {open.length ? "Cancel" : "Done"}
            </button>
            {open.length > 0 && (
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!ready.length || saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {saving ? <Loader2 size={13} className="animate-spin" /> : <Copy size={13} />}
                {saving ? "Copying…" : ready.length > 1 ? `Create ${ready.length} products` : "Create product"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
