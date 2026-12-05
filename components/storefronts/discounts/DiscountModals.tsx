"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Download, Loader2, Plus, Trash2, X } from "lucide-react";
import clsx from "clsx";
import { Bone } from "@/components/Skeletons";
import { authHeader, discountLabel, type Batch, type Discount } from "./shared";

export function DeleteDiscountModal({
  discount,
  batch,
  uses,
  deleting,
  error,
  onCancel,
  onConfirm,
}: {
  discount: Discount;
  batch: Batch | undefined;
  uses: number;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !deleting) onCancel();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [deleting, onCancel]);

  const isBatch = discount.unique_codes;
  const total = batch?.total ?? 0;
  const redeemed = batch?.redeemed ?? 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={() => {
        if (!deleting) onCancel();
      }}
    >
      <div
        className="w-full max-w-md rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
      >
        <div className="flex items-start gap-3 p-5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
            <Trash2 size={18} />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-ink">
              Delete {isBatch ? "code batch" : "discount code"}?
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="rounded-md bg-brand-700 px-2 py-0.5 font-mono text-xs font-semibold text-white">
                {discount.code}
              </code>
              <span className="text-xs text-ink-muted">
                {discountLabel(discount)} · {discount.brand === "both" ? "Both brands" : discount.brand}
              </span>
            </div>
            <p className="mt-3 text-sm text-ink-secondary">
              Shoppers will no longer be able to use{" "}
              {isBatch ? "any code in this batch" : "this code"}. This can&apos;t be undone.
            </p>

            {isBatch && total > 0 ? (
              <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                Removes all {total.toLocaleString()} generated codes
                {redeemed > 0 ? `, including ${redeemed.toLocaleString()} already redeemed` : ""}.
              </div>
            ) : null}

            {!isBatch && uses > 0 ? (
              <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                This code has been used {uses.toLocaleString()} {uses === 1 ? "time" : "times"}.
                Past orders keep their discount — you&apos;re only removing the code itself.
              </div>
            ) : null}

            {error ? (
              <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            ) : null}
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-brand-900/6 px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={deleting}
            className="rounded-lg px-3 py-2 text-sm font-medium text-ink-secondary transition hover:bg-brand-50/80 disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={deleting}
            className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
            Delete {isBatch ? "batch" : "code"}
          </button>
        </div>
      </div>
    </div>
  );
}

type CodeRow = {
  id: string;
  code: string;
  redeemed_at: string | null;
  order_id: string | null;
};

export function CodesModal({
  discount,
  onClose,
  onChanged,
  readOnly = false,
}: {
  discount: Discount;
  onClose: () => void;
  onChanged: () => void;
  /** View-only roles can look codes up and copy them, not generate more. */
  readOnly?: boolean;
}) {
  const [codes, setCodes] = useState<CodeRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [genCount, setGenCount] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(
        `/api/storefront-discounts/codes?discountId=${discount.id}`,
        { headers: await authHeader() }
      );
      const json = await res.json();
      if (res.ok) {
        setCodes((json.codes as CodeRow[]) ?? []);
        setErr(null);
      } else {
        setErr(json?.error ?? "Failed to load codes");
      }
    } finally {
      setLoading(false);
    }
  }, [discount.id]);

  useEffect(() => {
    load();
  }, [load]);

  async function generate() {
    const n = Number(genCount);
    if (!Number.isFinite(n) || n <= 0) return;
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/storefront-discounts/codes", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ discountId: discount.id, count: n, prefix: discount.code }),
      });
      const json = await res.json();
      if (res.ok) {
        setGenCount("");
        await load();
        onChanged();
      } else {
        setErr(json?.error ?? "Generation failed");
      }
    } finally {
      setBusy(false);
    }
  }

  const available = codes.filter((c) => !c.redeemed_at);
  const redeemed = codes.length - available.length;

  function copyAvailable() {
    navigator.clipboard.writeText(available.map((c) => c.code).join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  function downloadCsv() {
    const rows = [
      ["code", "status", "redeemed_at", "order_id"],
      ...codes.map((c) => [
        c.code,
        c.redeemed_at ? "redeemed" : "available",
        c.redeemed_at ?? "",
        c.order_id ?? "",
      ]),
    ];
    const csv = rows
      .map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${discount.code}-codes.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-lg flex-col rounded-xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Codes · <span className="font-mono">{discount.code}</span>
            </h3>
            <p className="text-xs text-ink-subtle">
              {codes.length} generated · {redeemed} redeemed · {available.length} available
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-subtle transition hover:bg-brand-50/80 hover:text-ink"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-brand-900/6 px-5 py-3">
          <button
            type="button"
            onClick={copyAvailable}
            disabled={available.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-900/10 px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-brand-50/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Copy size={13} /> {copied ? "Copied!" : "Copy available"}
          </button>
          <button
            type="button"
            onClick={downloadCsv}
            disabled={codes.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-brand-900/10 px-2.5 py-1.5 text-xs font-medium text-ink-secondary transition hover:bg-brand-50/60 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download size={13} /> Download CSV
          </button>
          <div className={clsx("ml-auto flex items-center gap-1.5", readOnly && "hidden")}>
            <input
              value={genCount}
              onChange={(e) => setGenCount(e.target.value.replace(/[^\d]/g, ""))}
              placeholder="50"
              inputMode="numeric"
              className="w-20 rounded-lg border border-brand-900/10 px-2.5 py-1.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-500/25"
            />
            <button
              type="button"
              onClick={generate}
              disabled={busy || !genCount}
              className="inline-flex items-center gap-1.5 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
              Generate
            </button>
          </div>
        </div>

        {err ? (
          <div className="border-b border-red-100 bg-red-50 px-5 py-2 text-xs text-red-600">{err}</div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
          {loading ? (
            <div role="status">
              <span className="sr-only">Loading codes…</span>
              <div aria-hidden className="grid animate-pulse grid-cols-1 gap-1.5 sm:grid-cols-2">
                {Array.from({ length: 8 }).map((_, i) => (
                  <div key={i} className="flex items-center rounded-lg border border-brand-900/6 px-2.5 py-2">
                    <Bone className="h-3" width={i % 2 ? "55%" : "65%"} />
                  </div>
                ))}
              </div>
            </div>
          ) : codes.length === 0 ? (
            <p className="py-8 text-center text-sm text-ink-subtle">
              No codes yet — generate a batch above.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {codes.map((c) => (
                <div
                  key={c.id}
                  className={clsx(
                    "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 font-mono text-xs",
                    c.redeemed_at
                      ? "border-brand-900/6 bg-brand-50/50 text-ink-subtle line-through"
                      : "border-brand-900/10 text-ink-secondary"
                  )}
                >
                  <span className="truncate">{c.code}</span>
                  {c.redeemed_at ? (
                    <span className="shrink-0 not-italic no-underline text-[10px] text-ink-subtle">
                      used
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
