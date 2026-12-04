"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Download, Loader2, Pencil, Plus, Send, Sparkles, Undo2, X } from "lucide-react";
import { openHelpAssistant } from "@/components/HelpAssistant";
import PartCombobox, { type CatalogPart } from "@/components/accounting/PartCombobox";
import { amazonPoNum } from "@/lib/amazonFishbowlEstimate";
import { supabaseBrowser } from "@/lib/supabase/browser";
import {
  JE_COLUMNS,
  JE_COLUMN_LABELS,
  compareWithFishbowl,
  groupsByType,
  summarizeBySku,
  type FishbowlComparison,
  type JeColumn,
  type SavedSettlement,
  type SkuFix,
} from "@/lib/amazonSettlement";

/* Shared by Accounting → Amazon Payments (the list) and each entry's own page
   (/accounting/amazon-payments/[settlementId]). */

export const AMAZON_SETTLEMENTS_API = "/api/accounting/amazon-settlements";
export const entryHref = (je: Pick<SavedSettlement, "settlementId">) =>
  `/accounting/amazon-payments/${encodeURIComponent(je.settlementId)}`;

export const money = (n: number) => {
  const s = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return n < 0 ? `(${s})` : s;
};

export const shortDate = (ymd: string) =>
  ymd
    ? new Date(`${ymd}T12:00:00`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";

/** Does the hand-keyed Fishbowl sales order match the settlement? (lib/amazonSettlement.ts compareWithFishbowl) */
export type FishbowlCheck = FishbowlComparison;
export const fishbowlCheck = (je: SavedSettlement): FishbowlCheck => compareWithFishbowl(je);

/** "Julie · Nov 10, 2026" — who uploaded the file and when. */
export const uploadedLabel = (je: SavedSettlement) => {
  const when = je.createdAt
    ? new Date(je.createdAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "";
  return [je.uploadedBy, when].filter(Boolean).join(" · ");
};

/* Amazon Data by SKU: the bookkeeping sheet's per-product columns. Advertising
   and FBA Fees have no SKU, so they only appear if some SKU line lands there. */
const SKU_SHEET_COLUMNS: JeColumn[] = ["sales", "shipping", "amazonFees", "promoRebates", "refundedSales", "other"];

const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;

export function downloadFile(name: string, rows: string[][]) {
  const csv = rows.map((r) => r.map(csvCell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Every line type behind the entry, with SKUs merged away. */
export function LineTypeBreakdown({ je }: { je: SavedSettlement }) {
  const types = useMemo(() => groupsByType(je.groups), [je.groups]);
  return (
    <table className="text-xs tabular-nums">
      <tbody>
        {JE_COLUMNS.map((c) =>
          types
            .filter((g) => g.column === c)
            .map((g, i) => (
              <tr key={`${c}-${i}`} className={i === 0 ? "border-t border-gray-200" : ""}>
                <td className="pr-6 py-1 font-medium text-gray-900 whitespace-nowrap">{i === 0 ? JE_COLUMN_LABELS[c] : ""}</td>
                <td className="pr-6 py-1 text-gray-600 whitespace-nowrap">
                  {g.transactionType} › {g.amountType} › {g.amountDescription}
                </td>
                <td className="pr-6 py-1 text-gray-400 text-right">{g.count}×</td>
                <td className="py-1 text-right text-gray-900">{money(g.cents / 100)}</td>
              </tr>
            )),
        )}
      </tbody>
    </table>
  );
}

/** The journal entry itself — every column, like the sheet's yellow summary row. */
export function EntryColumns({ je }: { je: SavedSettlement }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
      <table className="w-full text-xs tabular-nums">
        <thead>
          <tr className="bg-[#0b2a4a] text-white">
            {[...JE_COLUMNS.map((c) => JE_COLUMN_LABELS[c]), "Total"].map((h) => (
              <th key={h} className="px-2.5 py-1.5 text-right font-semibold whitespace-nowrap">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="bg-yellow-100 font-medium text-gray-900">
            {JE_COLUMNS.map((c) => (
              <td key={c} className="px-2.5 py-1.5 text-right whitespace-nowrap">
                {money(je.columns[c])}
              </td>
            ))}
            <td className="px-2.5 py-1.5 text-right whitespace-nowrap font-semibold">{money(je.total)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/** Main-table cell: the Fishbowl sales order this settlement was keyed as. */
/**
 * Ask, then create the settlement's Fishbowl ESTIMATE (never a sales order).
 * Returns null when the user cancels; throws with the server's message on failure.
 */
export async function createFishbowlEstimate(je: SavedSettlement): Promise<{ soNum: string; created: boolean } | null> {
  if (
    !window.confirm(
      `Create a Fishbowl ESTIMATE for ${je.label}?\n\nAMAZON - CUSTOMER · PO ${poLabel(je)} · Amazon Warehouse · $${money(je.columns.sales)}\n\nSomeone reviews and converts it in Fishbowl.`,
    )
  )
    return null;
  const res = await fetch(`${AMAZON_SETTLEMENTS_API}?estimate=${encodeURIComponent(je.settlementId)}`, {
    method: "POST",
    headers: await authHeader(),
  });
  const j = (await res.json()) as { soNum?: string; created?: boolean; error?: string };
  if (!res.ok || !j.soNum) throw new Error(j.error ?? "Couldn't create the estimate.");
  return { soNum: j.soNum, created: !!j.created };
}

/**
 * List cell: the Fishbowl sales order this settlement was keyed as. "Not
 * entered" is the lever — with `onPush` it creates the estimate in one click
 * (when the original file is kept; otherwise the row opens the entry, which
 * has Upload file again).
 */
export function FishbowlBadge({
  check,
  onPush,
  pushing,
  pushed,
  failed,
  canPush = true,
}: {
  check: FishbowlCheck;
  onPush?: () => void;
  pushing?: boolean;
  pushed?: { soNum: string; created: boolean } | null;
  /** The last push's error, shown on the row so a failure can't go unnoticed. */
  failed?: string | null;
  canPush?: boolean;
}) {
  if (check.state === "missing" && failed && !pushing && onPush) {
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          onPush();
        }}
        title={`${failed}\n\nClick to try again — if it was created, the retry finds it instead of making a second one.`}
        className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 font-medium text-red-700 ring-1 ring-red-200 hover:bg-red-100"
      >
        <AlertTriangle size={11} /> Push failed · Retry
      </button>
    );
  }
  if (check.state === "missing" && pushing) {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-amber-800">
        <Loader2 size={11} className="animate-spin" /> Creating estimate… (up to a minute)
      </span>
    );
  }
  if (check.state === "missing" && pushed) {
    return (
      <span className="inline-flex items-center gap-1 font-medium text-green-700" title="Estimate created — it shows as matched after the next Fishbowl sync">
        <CheckCircle2 size={12} /> Estimate SO {pushed.soNum}
      </span>
    );
  }
  if (check.state === "missing" && onPush && canPush) {
    return (
      <button
        onClick={(e) => {
          e.stopPropagation();
          onPush();
        }}
        disabled={pushing}
        title="Create the Fishbowl estimate for this settlement"
        className="inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 font-medium text-amber-800 ring-1 ring-amber-300 hover:bg-amber-200 disabled:opacity-60"
      >
        {pushing ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />} Not entered · Push
      </button>
    );
  }
  if (check.state === "missing")
    return (
      <span className="font-medium text-amber-700" title={canPush ? undefined : "Open the entry and upload its file again to push it"}>
        Not entered
      </span>
    );
  return (
    <span className={`inline-flex items-center gap-1 font-medium ${check.state === "ok" ? "text-green-700" : "text-red-700"}`}>
      {check.state === "ok" ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />} SO {check.num}
    </span>
  );
}

/** Detail line: is it in Fishbowl, and does what was keyed match the file? */
export function FishbowlStatus({
  je,
  onCreateEstimate,
  pushing,
  pushed,
}: {
  je: SavedSettlement;
  /** Creates the Fishbowl estimate (the entry page passes it; omitted = no button). */
  onCreateEstimate?: () => void;
  pushing?: boolean;
  /** Set once an estimate was created/found this visit — before the 3×/day sync catches up. */
  pushed?: { soNum: string; created: boolean } | null;
}) {
  const check = fishbowlCheck(je);
  if (check.state === "missing" && pushed) {
    return (
      <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs text-green-800">
        <span className="font-semibold">
          {pushed.created ? `Estimate SO ${pushed.soNum} created in Fishbowl` : `Already in Fishbowl as SO ${pushed.soNum}`}
        </span>{" "}
        — review and convert it there. The check against the file runs once Fishbowl syncs here (3× a day).
      </div>
    );
  }
  if (check.state === "missing") {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        <span className="flex-1">
          <span className="font-semibold">Not in Fishbowl yet.</span> Create it as an estimate for AMAZON - CUSTOMER, Customer PO{" "}
          <span className="font-mono">{poLabel(je)}</span>, Amazon Warehouse — one line per SKU at the Qty below (total $
          {money(je.columns.sales)}).
        </span>
        {onCreateEstimate && (
          <button
            onClick={onCreateEstimate}
            disabled={pushing || !je.hasFile}
            title={je.hasFile ? undefined : "Upload the settlement file again first — the estimate's lines come from it."}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#0b2a4a] px-2.5 py-1.5 font-medium text-white hover:bg-[#123a63] disabled:opacity-50"
          >
            {pushing ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />} Create Fishbowl estimate
          </button>
        )}
      </div>
    );
  }
  const ok = check.state === "ok";
  const investigate = () =>
    openHelpAssistant(
      `Investigate why Fishbowl SO ${check.num} doesn't match Amazon settlement ${je.settlementId} (${je.label}). Explain what most likely happened and exactly what to change in Fishbowl.`,
      { fresh: true },
    );
  return (
    <div
      className={`rounded-lg border px-3 py-2 text-xs space-y-1.5 ${ok ? "border-green-200 bg-green-50 text-green-800" : "border-red-200 bg-red-50 text-red-800"}`}
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="flex-1">
          <span className="font-semibold">
            Fishbowl SO {check.num} ({check.status}, PO {je.fishbowl?.customerPO})
          </span>
          {je.fishbowl?.source === "live" && (
            <span className="opacity-80" title="The app's copy of Fishbowl orders syncs 3× a day; until then this entry reads Fishbowl directly.">
              {" "}
              · read live from Fishbowl (the list catches up at the next sync)
            </span>
          )}
          {check.totalDiff === 0
            ? ` · order total matches Sales ($${money(je.columns.sales)})`
            : ` · order total $${money(je.fishbowl?.total ?? 0)} vs Sales $${money(je.columns.sales)}`}
          {check.diffs === null
            ? " · units not checked — upload this settlement's file again to compare quantities"
            : check.diffs.length === 0
              ? " · every SKU's quantity and amount matches"
              : ""}
        </div>
        {!ok && (
          <button
            onClick={investigate}
            className="inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 font-medium text-red-800 ring-1 ring-red-200 hover:bg-red-100"
          >
            <Sparkles size={12} /> Investigate with Sage
          </button>
        )}
      </div>
      {check.explanation.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-4">
          {check.explanation.map((x) => (
            <li key={x}>{x}</li>
          ))}
        </ul>
      )}
      {check.diffs && check.diffs.length > 0 && (
        <table className="mt-1 w-full tabular-nums">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-red-700/80">
              <th className="py-0.5 pr-3 font-semibold">SKU</th>
              <th className="py-0.5 pr-3 text-right font-semibold">Fishbowl</th>
              <th className="py-0.5 pr-3 text-right font-semibold">Amazon</th>
              <th className="py-0.5 font-semibold">Why</th>
            </tr>
          </thead>
          <tbody>
            {check.diffs.map((d) => (
              <tr key={d.sku} className="border-t border-red-200/70 align-top">
                <td className="py-1 pr-3 font-medium whitespace-nowrap">
                  {d.sku}
                  {je.skuNames?.[d.sku] && <div className="font-normal text-red-700/80">{je.skuNames[d.sku]}</div>}
                </td>
                <td className="py-1 pr-3 text-right whitespace-nowrap">
                  {d.fishbowlUnits}
                  {d.fishbowlAmount !== null && <span className="text-red-700/80"> · {money(d.fishbowlAmount)}</span>}
                </td>
                <td className="py-1 pr-3 text-right whitespace-nowrap">
                  {d.amazonUnits} <span className="text-red-700/80">· {money(d.amazonSales)}</span>
                </td>
                <td className="py-1">{d.explanation}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

/** The Customer PO an Amazon estimate uses: "10/08-10/22/2026" (lib/amazonFishbowlEstimate.ts). */
export function poLabel(je: SavedSettlement): string {
  return je.startDate && je.endDate ? amazonPoNum(je) : je.settlementId;
}

type DraftLine = { part: string; quantity: string; unitPrice: string };

/** Save a SKU correction on an entry; returns the entry with it applied. */
async function saveSkuFix(settlementId: string, from: string, fix: SkuFix | null): Promise<SavedSettlement> {
  const res = await fetch(`${AMAZON_SETTLEMENTS_API}?sku=${encodeURIComponent(settlementId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(await authHeader()) },
    body: JSON.stringify(Array.isArray(fix) ? { from, lines: fix } : { from, to: fix ?? "" }),
  });
  const j = (await res.json().catch(() => ({}))) as { entry?: SavedSettlement; error?: string };
  if (!res.ok || !j.entry) throw new Error(j.error ?? "Couldn't change that SKU.");
  return j.entry;
}

const toCents = (s: string) => Math.round(Number(s) * 100);

/**
 * Change one SKU from Amazon's file: book it as a Fishbowl part, or break it
 * up into several lines (a kit into its parts). The lines must add up to the
 * SKU's Sales to the cent — Save stays off until they do.
 */
function SkuChangeModal({
  je,
  sku,
  parts,
  onClose,
  onSaved,
}: {
  je: SavedSettlement;
  /** The SKU as it is in Amazon's file. */
  sku: string;
  parts: CatalogPart[];
  onClose: () => void;
  onSaved: (entry: SavedSettlement) => void;
}) {
  const source = je.skuSources?.[sku] ?? { units: null, sales: 0 };
  const current = je.skuMap?.[sku];
  const salesCents = Math.round(source.sales * 100);
  const evenPrice = source.units && salesCents % source.units === 0 ? (salesCents / source.units / 100).toFixed(2) : "";
  const [lines, setLines] = useState<DraftLine[]>(() =>
    Array.isArray(current)
      ? current.map((l) => ({ part: l.part, quantity: String(l.quantity), unitPrice: l.unitPrice.toFixed(2) }))
      : [{ part: typeof current === "string" ? current : "", quantity: source.units ? String(source.units) : "", unitPrice: evenPrice }],
  );
  // Until a quantity or price is touched (or a line added) this is a plain
  // rename: Amazon's own quantities and prices, under another part.
  const [reshaped, setReshaped] = useState(Array.isArray(current));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !saving) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [saving, onClose]);

  const setLine = (i: number, patch: Partial<DraftLine>) => {
    if ("quantity" in patch || "unitPrice" in patch) setReshaped(true);
    setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  };
  const known = (typed: string) => parts.find((p) => p.part.toLowerCase() === typed.trim().toLowerCase());
  const partOf = (typed: string) => (known(typed)?.part ?? typed).trim();
  const lineCents = (l: DraftLine) => (Number(l.quantity) || 0) * (toCents(l.unitPrice) || 0);
  const total = lines.reduce((s, l) => s + lineCents(l), 0);
  const diff = total - salesCents;
  const lineOk = (l: DraftLine) =>
    !!l.part.trim() && Number.isInteger(Number(l.quantity)) && Number(l.quantity) > 0 && /^\d+(\.\d{1,2})?$/.test(l.unitPrice.trim());
  const rename = !reshaped && lines.length === 1;
  const ties = rename || diff === 0;
  const ready = rename ? !!lines[0].part.trim() : lines.every(lineOk) && diff === 0;
  const usd = (c: number) => `$${money(c / 100)}`;

  const submit = async (fix: SkuFix | null) => {
    setSaving(true);
    setError(null);
    try {
      onSaved(await saveSkuFix(je.settlementId, sku, fix));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't change that SKU.");
      setSaving(false);
    }
  };
  const save = () =>
    void submit(
      rename
        ? partOf(lines[0].part)
        : lines.map((l) => ({ part: partOf(l.part), quantity: Number(l.quantity), unitPrice: toCents(l.unitPrice) / 100 })),
    );

  const num =
    "w-full rounded-lg border border-line bg-surface px-3 py-2 text-right text-sm tabular-nums text-ink placeholder:text-ink-subtle focus:border-brand-400 focus:outline-none disabled:opacity-60";
  const cols = "grid grid-cols-[minmax(0,1fr)_4.5rem_6.5rem_6rem_1.75rem] items-start gap-x-2.5";
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" onMouseDown={saving ? undefined : onClose}>
      <div className="absolute inset-0 bg-gray-900/40 backdrop-blur-sm" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="sku-change-title"
        className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3 px-6 pt-6">
          <div className="min-w-0 flex-1">
            <h3 id="sku-change-title" className="text-lg font-semibold text-ink">
              Change SKU
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">
              Choose the Fishbowl part to book this as. Breaking up a kit? Add a line for each part.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="-mr-1.5 -mt-1 rounded-lg p-1.5 text-ink-subtle transition hover:bg-surface-sunken hover:text-ink"
          >
            <X size={16} />
          </button>
        </div>

        <dl className="mx-6 mt-4 grid grid-cols-[minmax(0,1fr)_auto_auto] gap-x-8 rounded-xl bg-surface-sunken px-4 py-3">
          <div className="min-w-0">
            <dt className="text-xs text-ink-muted">Amazon SKU</dt>
            <dd className="mt-0.5 truncate text-sm font-semibold text-ink">{sku}</dd>
          </div>
          <div className="text-right">
            <dt className="text-xs text-ink-muted">Units</dt>
            <dd className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{source.units ?? "–"}</dd>
          </div>
          <div className="text-right">
            <dt className="text-xs text-ink-muted">Sales</dt>
            <dd className="mt-0.5 text-sm font-semibold tabular-nums text-ink">{usd(salesCents)}</dd>
          </div>
        </dl>

        <form
          className="px-6 pb-6 pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (ready && !saving) save();
          }}
        >
          <div className={`${cols} pb-1.5 text-xs font-medium text-ink-muted`}>
            <span>Fishbowl part</span>
            <span className="text-right">Qty</span>
            <span className="text-right">Unit price</span>
            <span className="text-right">Line total</span>
            <span />
          </div>
          <div className="space-y-2.5">
            {lines.map((l, i) => (
              <div key={i} className={cols}>
                <div className="min-w-0">
                  <PartCombobox
                    parts={parts}
                    value={l.part}
                    onChange={(part) => setLine(i, { part })}
                    label={`Line ${i + 1} part`}
                    autoFocus={i === lines.length - 1}
                    disabled={saving}
                  />
                  {l.part.trim() ? (
                    <p className={`mt-1 truncate text-xs ${known(l.part) ? "text-ink-muted" : "text-amber-700"}`}>
                      {known(l.part)?.name ?? "Not in the catalog. Check the part number."}
                    </p>
                  ) : null}
                </div>
                <input
                  value={l.quantity}
                  onChange={(e) => setLine(i, { quantity: e.target.value })}
                  inputMode="numeric"
                  aria-label={`Line ${i + 1} quantity`}
                  disabled={saving}
                  className={num}
                />
                <input
                  value={l.unitPrice}
                  onChange={(e) => setLine(i, { unitPrice: e.target.value })}
                  inputMode="decimal"
                  placeholder="0.00"
                  aria-label={`Line ${i + 1} unit price`}
                  disabled={saving}
                  className={num}
                />
                <span className="py-2 text-right text-sm tabular-nums text-ink">{usd(lineCents(l))}</span>
                {lines.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setReshaped(true);
                      setLines((ls) => ls.filter((_, k) => k !== i));
                    }}
                    disabled={saving}
                    aria-label={`Remove line ${i + 1}`}
                    className="mt-1 rounded-lg p-1.5 text-ink-subtle transition hover:bg-surface-sunken hover:text-red-600"
                  >
                    <X size={14} />
                  </button>
                ) : (
                  <span />
                )}
              </div>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setReshaped(true);
                // The new line starts with whatever is still missing, at qty 1.
                setLines((ls) => [...ls, { part: "", quantity: "1", unitPrice: diff < 0 ? (-diff / 100).toFixed(2) : "" }]);
              }}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-ink transition hover:bg-surface-sunken"
            >
              <Plus size={14} /> Add line
            </button>
            <span
              role="status"
              className={`ml-auto inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium tabular-nums ${
                ties ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"
              }`}
            >
              {ties ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
              {rename
                ? `Amazon's quantities and prices · ${usd(salesCents)}`
                : diff === 0
                  ? `Adds up to ${usd(salesCents)}`
                  : `${usd(total)} of ${usd(salesCents)} · ${usd(Math.abs(diff))} ${diff > 0 ? "over" : "short"}`}
            </span>
          </div>

          {error && <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}

          <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
            {current !== undefined && (
              <button
                type="button"
                onClick={() => void submit(null)}
                disabled={saving}
                className="mr-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-medium text-ink-muted transition hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
              >
                <Undo2 size={14} /> Put back as Amazon sent it
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-xl px-4 py-2.5 text-sm font-medium text-gray-700 transition hover:bg-gray-100 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!ready || saving}
              className="inline-flex items-center gap-2 rounded-xl bg-gray-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-gray-800 disabled:opacity-40"
            >
              {saving && <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" />}
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/**
 * Amazon Data by SKU: one row per product, plus the lines with no SKU, tying
 * back to the entry. With `onChange` (the entry's own page) a SKU can be
 * changed — the pencil opens a dialog to book it as a Fishbowl part, or break
 * it up into several — for when Amazon's listing SKU isn't a part number. The
 * change is kept on the entry and used for the Fishbowl estimate; the file
 * isn't touched.
 */
export function SkuTable({ je, onChange }: { je: SavedSettlement; onChange?: (entry: SavedSettlement) => void }) {
  const { hasSkus, rows, unassigned } = useMemo(() => summarizeBySku(je.groups), [je.groups]);
  const [editing, setEditing] = useState<string | null>(null);
  const [parts, setParts] = useState<CatalogPart[] | null>(null);
  const canEdit = !!onChange && je.skuMap !== undefined;
  // Amazon's SKUs that were changed into each part shown.
  const changedFrom = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const [from, fix] of Object.entries(je.skuMap ?? {})) {
      for (const to of new Set(typeof fix === "string" ? [fix] : fix.map((l) => l.part))) m.set(to, [...(m.get(to) ?? []), from]);
    }
    return m;
  }, [je.skuMap]);
  /** A row that is a SKU from the file, not yet changed. */
  const isRaw = (sku: string) => !!je.skuSources?.[sku] && !(sku in (je.skuMap ?? {}));

  const startEdit = (sku: string) => {
    setEditing(sku);
    if (!parts) {
      void (async () => {
        try {
          const res = await fetch(`${AMAZON_SETTLEMENTS_API}?parts=1`, { headers: await authHeader() });
          const j = (await res.json()) as { parts?: CatalogPart[] };
          setParts(j.parts ?? []);
        } catch {
          setParts([]); // still typeable without suggestions
        }
      })();
    }
  };

  if (!hasSkus) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
        This entry was saved before SKUs were kept. Upload its settlement file again to see Amazon Data by SKU.
      </div>
    );
  }

  const cols = JE_COLUMNS.filter((c) => SKU_SHEET_COLUMNS.includes(c) || rows.some((r) => r.columns[c] !== 0));
  const sum = (c: JeColumn) => rows.reduce((s, r) => s + Math.round(r.columns[c] * 100), 0) / 100;
  const skuTotal = rows.reduce((s, r) => s + Math.round(r.total * 100), 0) / 100;
  // What the SKU table leaves out, by entry column (Advertising, FBA Fees…).
  const unassignedParts = JE_COLUMNS.filter((c) => unassigned.columns[c] !== 0).map(
    (c) => `${JE_COLUMN_LABELS[c]} ${money(unassigned.columns[c])}`,
  );
  const head = ["SKU", "Description", "Qty", ...cols.map((c) => JE_COLUMN_LABELS[c]), "Total"];
  const hasUnits = rows[0]?.units != null;
  const units = rows.reduce((s, r) => s + (r.units ?? 0), 0);
  // Units keyed in Fishbowl, where they differ from the file.
  const check = fishbowlCheck(je);
  const fbDiff = new Map(
    check.state !== "missing" ? (check.diffs ?? []).filter((d) => d.fishbowlUnits !== d.amazonUnits).map((d) => [d.sku, d.fishbowlUnits]) : [],
  );
  const qty = (r: { units: number | null }) => (r.units == null ? "" : String(r.units));
  // Fishbowl's line price: Sales ÷ units.
  const unitPrice = (r: { units: number | null; columns: Record<JeColumn, number> }) =>
    r.units ? (r.columns.sales / r.units).toFixed(2) : "";

  const download = () =>
    downloadFile(`amazon-by-sku-${je.startDate || je.settlementId}.csv`, [
      [...head.slice(0, 3), "Unit Price", ...head.slice(3)],
      ...rows.map((r) => [
        r.sku,
        je.skuNames?.[r.sku] ?? "",
        qty(r),
        unitPrice(r),
        ...cols.map((c) => r.columns[c].toFixed(2)),
        r.total.toFixed(2),
      ]),
      ["Total by SKU", "", hasUnits ? String(units) : "", "", ...cols.map((c) => sum(c).toFixed(2)), skuTotal.toFixed(2)],
      ["No SKU", unassignedParts.join("; "), "", "", ...cols.map(() => ""), unassigned.total.toFixed(2)],
      ["Journal entry total", je.label, "", "", ...cols.map(() => ""), je.total.toFixed(2)],
    ]);

  return (
    <div className="space-y-1.5">
      {editing && parts && (
        <SkuChangeModal
          key={editing}
          je={je}
          sku={editing}
          parts={parts}
          onClose={() => setEditing(null)}
          onSaved={(entry) => {
            setEditing(null);
            onChange?.(entry);
          }}
        />
      )}
      <div className="flex items-center gap-3 pt-2">
        <h3 className="text-sm font-semibold text-gray-900">Amazon Data by SKU</h3>
        <span className="text-xs text-gray-500">{rows.length} products</span>
        {canEdit && (
          <span className="text-xs text-gray-400">A SKU that isn&apos;t a Fishbowl part, or a kit to break up? Use the pencil.</span>
        )}
        <button onClick={download} className="ml-auto inline-flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900">
          <Download size={13} /> Download CSV
        </button>
      </div>
      <div className="overflow-x-auto rounded-lg border border-gray-300 bg-white">
        <table className="w-full text-xs tabular-nums">
          <thead>
            <tr className="bg-[#0b2a4a] text-white">
              {head.map((h, i) => (
                <th key={h} className={`px-2.5 py-1.5 font-semibold whitespace-nowrap ${i < 2 ? "text-left" : "text-right"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.sku} className={`border-t border-gray-100 ${i % 2 ? "bg-gray-50/60" : ""}`}>
                <td className="px-2.5 py-1 whitespace-nowrap font-medium text-gray-900">
                  <span className="inline-flex items-center gap-1.5">
                    {r.sku}
                    {canEdit && isRaw(r.sku) && (
                      <button
                        type="button"
                        onClick={() => startEdit(r.sku)}
                        title="Change this SKU, or break it up into parts"
                        aria-label={`Change SKU ${r.sku}`}
                        className="text-gray-300 hover:text-[#0b2a4a]"
                      >
                        <Pencil size={11} />
                      </button>
                    )}
                  </span>
                  {(changedFrom.get(r.sku) ?? []).map((from) => (
                    <div key={from} className="mt-0.5 flex items-center gap-1 font-normal text-gray-500">
                      {Array.isArray(je.skuMap?.[from]) ? "Part of Amazon SKU" : "Amazon SKU"}: {from}
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => startEdit(from)}
                          title={`Change how ${from} is booked, or put it back`}
                          aria-label={`Change the correction for ${from}`}
                          className="text-gray-400 hover:text-[#0b2a4a]"
                        >
                          <Pencil size={11} />
                        </button>
                      )}
                    </div>
                  ))}
                </td>
                <td className="px-2.5 py-1 text-gray-600">
                  {je.skuNames?.[r.sku] ?? (
                    <span className={canEdit ? "font-medium text-amber-700" : "text-gray-400"}>
                      Not in the catalog{canEdit ? " · Fishbowl may reject this line" : ""}
                    </span>
                  )}
                </td>
                <td className="px-2.5 py-1 text-right whitespace-nowrap text-gray-900">
                  {r.units == null ? <span className="text-gray-300">–</span> : r.units}
                  {fbDiff.has(r.sku) && (
                    <span
                      className="ml-1.5 rounded bg-red-100 px-1 font-medium text-red-700"
                      title="Units on the Fishbowl sales order"
                    >
                      FB {fbDiff.get(r.sku)}
                    </span>
                  )}
                </td>
                {cols.map((c) => (
                  <td key={c} className="px-2.5 py-1 text-right whitespace-nowrap text-gray-800">
                    {r.columns[c] === 0 ? <span className="text-gray-300">–</span> : money(r.columns[c])}
                  </td>
                ))}
                <td className="px-2.5 py-1 text-right whitespace-nowrap font-semibold text-gray-900">{money(r.total)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-gray-300">
            <tr className="font-semibold text-gray-900">
              <td className="px-2.5 py-1.5" colSpan={2}>
                Total by SKU
              </td>
              <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{hasUnits ? units : ""}</td>
              {cols.map((c) => (
                <td key={c} className="px-2.5 py-1.5 text-right whitespace-nowrap">
                  {money(sum(c))}
                </td>
              ))}
              <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{money(skuTotal)}</td>
            </tr>
            {unassigned.total !== 0 && (
              <tr className="text-gray-600">
                <td className="px-2.5 py-1" colSpan={3 + cols.length}>
                  No SKU (in the entry only)
                  {unassignedParts.length ? ` — ${unassignedParts.join(", ")}` : ""}
                </td>
                <td className="px-2.5 py-1 text-right whitespace-nowrap">{money(unassigned.total)}</td>
              </tr>
            )}
            <tr className="font-semibold text-gray-900 bg-yellow-100">
              <td className="px-2.5 py-1.5" colSpan={3 + cols.length}>
                Journal entry total
              </td>
              <td className="px-2.5 py-1.5 text-right whitespace-nowrap">{money(je.total)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
