"use client";

/* Archive or delete products, with their MarketTime and Faire listings
   (lib/productRemoval.ts). Says where each is listed first, then works through
   them a few at a time with a result for each. */

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Archive, Check, Loader2, Trash2, X } from "lucide-react";
import clsx from "clsx";
import type { RemovalCheck, RemovalResult } from "@/lib/productRemoval";
import { SITE_NAME } from "@/lib/marketplacePushRules";
import { callJson } from "./productApi";

export type RemoveMode = "archive" | "delete";
const AT_ONCE = 5;
const STATE = { none: "", live: "live", hidden: "hidden", ended: "discontinued", deleted: "deleted", pending: "verification pending" } as const;

export default function RemoveProductsModal({
  mode,
  products: given,
  onClose,
  onDone,
}: {
  mode: RemoveMode;
  products: { part: string; name: string; archived?: boolean }[];
  onClose: () => void;
  /** Called after each batch with the products that were archived or deleted. */
  onDone: (parts: string[]) => void;
}) {
  // As they were when this opened: rows must not vanish while results come in.
  const [products] = useState(given);
  const [check, setCheck] = useState<{ rows: RemovalCheck[]; errors: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [results, setResults] = useState<Record<string, RemovalResult>>({});
  const working = busy.size > 0;
  const del = mode === "delete";

  useEffect(() => {
    let on = true;
    callJson<{ rows: RemovalCheck[]; errors: string[] }>("/api/products/remove", { action: "check", parts: products.map((p) => p.part) })
      .then((c) => on && setCheck(c))
      .catch((e) => on && setError(e instanceof Error ? e.message : "The listings couldn't be checked."));
    return () => {
      on = false;
    };
  }, [products]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !working) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [working, onClose]);

  const byPart = new Map(check?.rows.map((r) => [r.part, r]));
  const bundlesOf = (part: string) => (del ? (byPart.get(part)?.bundles ?? []) : []);
  const clean = (part: string) => results[part]?.ok && !results[part].notes.length;
  const todo = products.filter((p) => !clean(p.part) && !bundlesOf(p.part).length);
  const started = Object.keys(results).length > 0;
  const n = products.length;
  const it = n === 1 ? "it" : "them";
  const offOnly = !del && products.every((p) => p.archived);

  async function go() {
    setError(null);
    const parts = todo.map((p) => p.part);
    for (let i = 0; i < parts.length; i += AT_ONCE) {
      const chunk = parts.slice(i, i + AT_ONCE);
      setBusy(new Set(chunk));
      try {
        const { results: got } = await callJson<{ results: RemovalResult[] }>("/api/products/remove", { action: mode, parts: chunk });
        setResults((cur) => ({ ...cur, ...Object.fromEntries(got.map((r) => [r.part, r])) }));
        const done = got.filter((r) => r.ok).map((r) => r.part);
        if (done.length) onDone(done);
      } catch (e) {
        const note = e instanceof Error ? e.message : "It didn't go through.";
        setResults((cur) => ({ ...cur, ...Object.fromEntries(chunk.map((part) => [part, { part, ok: false, notes: [note] }])) }));
      }
    }
    setBusy(new Set());
  }

  const title = offOnly ? `Turn off ${n === 1 ? "its" : "their"} listings?` : `${del ? "Delete" : "Archive"} ${n === 1 ? products[0].part : `${n} products`}?`;
  const ready = !!check && !working && todo.length > 0 && (!del || typed.trim().toUpperCase() === "DELETE");

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px]" onClick={working ? undefined : onClose} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="remove-title" className="relative flex max-h-full w-full max-w-xl flex-col rounded-2xl border border-gray-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-gray-100 px-6 py-4">
          <h2 id="remove-title" className="text-base font-semibold text-gray-900">
            {title}
          </h2>
          <button type="button" onClick={onClose} disabled={working} aria-label="Close" className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40">
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto px-6 py-5">
          {del ? (
            <p className="text-sm text-gray-600">
              This takes {it} out of the portal and off our stores, and deletes the MarketTime and Faire listings below, reviews included. <strong className="text-gray-900">It can&apos;t be undone.</strong>{" "}
              Fishbowl, past orders and sales history stay, and so do the photos in the Image Library.
            </p>
          ) : (
            <p className="text-sm text-gray-600">
              {offOnly ? `${n === 1 ? "It stays" : "They stay"} archived.` : `This takes ${it} off our stores and out of the forecast.`} On MarketTime {n === 1 ? "it becomes" : "they become"} unavailable, and on Faire
              out of stock. Nothing is deleted.
            </p>
          )}

          {check?.errors.map((e) => (
            <p key={e} className="flex items-start gap-1.5 text-sm text-red-700">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              {e}
            </p>
          ))}
          {!check && !error && (
            <p className="flex items-center gap-2 text-sm text-gray-500">
              <Loader2 size={14} className="animate-spin" /> Checking MarketTime and Faire…
            </p>
          )}

          <ul className="divide-y divide-gray-100">
            {products.map((p) => {
              const r = results[p.part];
              const listings = byPart.get(p.part)?.listings ?? [];
              const bundles = bundlesOf(p.part);
              return (
                <li key={p.part} className="py-2">
                  <span className="font-mono text-xs text-gray-500">{p.part}</span> <span className="text-sm font-medium text-gray-900">{p.name}</span>
                  {check && !r && (
                    <p className="text-xs text-gray-500">
                      {listings.length ? listings.map((l) => `${SITE_NAME[l.site]}: ${l.title} (${STATE[l.state]})`).join(" · ") : check.errors.length ? "" : "Not on MarketTime or Faire"}
                    </p>
                  )}
                  {bundles.length > 0 && (
                    <p className="text-xs text-red-700">
                      Used in {bundles.join("; ")}. Take it out of {bundles.length === 1 ? "that bundle" : "those bundles"} first. It will be skipped.
                    </p>
                  )}
                  {busy.has(p.part) ? (
                    <p className="flex items-center gap-1 text-xs text-gray-500">
                      <Loader2 size={12} className="animate-spin" /> Working…
                    </p>
                  ) : (
                    r && (
                      <p className={clsx("text-xs font-medium", !r.ok ? "text-red-700" : r.notes.length ? "text-amber-800" : "text-emerald-700")}>
                        {r.ok && !r.notes.length && <Check size={12} className="mr-1 inline" />}
                        {[r.ok ? (del ? "Deleted." : "Archived.") : "", ...r.notes].filter(Boolean).join(" ")}
                      </p>
                    )
                  )}
                </li>
              );
            })}
          </ul>

          {del && !started && (
            <label className="block text-sm text-gray-700">
              Type DELETE to confirm
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                className="mt-1 block w-40 rounded-lg border border-gray-200 px-2.5 py-1.5 font-mono text-sm focus:outline-none focus:ring-2 focus:ring-red-500/25"
              />
            </label>
          )}
          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-gray-100 px-6 py-3">
          <p className="text-xs text-gray-500">{working ? "Keep this open until it finishes." : ""}</p>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={onClose} disabled={working} className="rounded-lg px-3 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 disabled:opacity-40">
              {started && !working ? "Done" : "Cancel"}
            </button>
            {(!started || working || todo.length > 0) && (
              <button
                type="button"
                onClick={() => void go()}
                disabled={!ready}
                className={clsx(
                  "inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-40",
                  del ? "bg-red-600 hover:bg-red-700" : "bg-brand-700 hover:bg-brand-800",
                )}
              >
                {working ? <Loader2 size={13} className="animate-spin" /> : del ? <Trash2 size={13} /> : <Archive size={13} />}
                {working ? "Working…" : started ? `Try ${todo.length} again` : offOnly ? "Turn off" : del ? (todo.length > 1 ? `Delete ${todo.length}` : "Delete") : n > 1 ? `Archive ${n}` : "Archive"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
