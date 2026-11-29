import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { ForecastRow as Row, getInventoryStatus, Period } from "./types";
import { project, colorFor } from "./utils/forecast";
import { describeDemand } from "@/lib/seasonalDemand";
import { brandBadgeStyle, BrandSettings } from "@/lib/brand-settings";

type Props = {
  row: Row;
  periods: Period[];
  showBrand: boolean;
  brandSettings?: BrandSettings;
  onRowClick: (part: string) => void;
  onUpdateAvg: (part: string, value: number) => void;
  onUpdateOnOrder: (part: string, value: number) => void;
  onResetOnOrder: (part: string) => void;
};

const inputClass =
  "w-14 h-7 rounded-md border border-gray-200 bg-gray-50 px-1.5 text-xs text-right text-gray-700 placeholder:text-gray-300 outline-none focus:ring-2 focus:ring-gray-300 focus:bg-white transition tabular-nums";

function formatNumber(n: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
}

function parseFormatted(value: string): number {
  const numeric = value.replace(/[^\d]/g, "");
  return numeric ? Number(numeric) : 0;
}

/** Signed, so the direction reads at a glance: + means Point B holds more. */
export function formatVariance(row: Row): string {
  if (row.on_hand_source === "pending") return "…";
  if (row.variance == null) return "—";
  if (row.variance === 0) return "0";
  return `${row.variance > 0 ? "+" : "−"}${formatNumber(Math.abs(row.variance))}`;
}

export function varianceClass(v: number | null | undefined): string {
  if (v == null || v === 0) return "text-gray-400";
  return v > 0 ? "text-blue-700 font-medium" : "text-red-700 font-medium";
}

/* ─── Variance card: shown on hover of the PB Available cell ───
   The Point B breakdown (physical → available) and how its physical count
   compares with Fishbowl. Rendered in a portal with fixed positioning, because
   the table scrolls sideways and would clip an absolutely-placed card. */

const CARD_W = 248;

function VarianceCard({ row, anchor }: { row: Row; anchor: DOMRect }) {
  // Right-align to the cell; flip above it when there's no room below.
  const left = Math.max(8, Math.min(anchor.right - CARD_W, window.innerWidth - CARD_W - 8));
  const below = anchor.bottom + 230 < window.innerHeight;
  const pos = below ? { top: anchor.bottom + 4 } : { bottom: window.innerHeight - anchor.top + 4 };

  const line = (label: string, value: string, cls?: string) => (
    <div className="flex items-baseline justify-between gap-4">
      <span className="text-gray-500">{label}</span>
      <span className={clsx("tabular-nums", cls ?? "text-gray-800")}>{value}</span>
    </div>
  );
  const onPointB = row.on_hand_source === "pointb";
  const note =
    row.variance_note ??
    (row.on_hand_source === "fishbowl" ? "Point B unavailable. The forecast uses Fishbowl's count." : null);

  return createPortal(
    <div
      role="tooltip"
      style={{ position: "fixed", left, width: CARD_W, ...pos }}
      className="pointer-events-none z-50 rounded-xl border border-gray-200 bg-white p-3 text-left text-xs shadow-lg"
    >
      <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-gray-400">
        Variance · {row.part}
      </div>

      <div className="space-y-1">
        {row.pointb_physical != null && line("Point B physical", formatNumber(row.pointb_physical))}
        {line("Fishbowl on hand", row.fishbowl_on_hand != null ? formatNumber(row.fishbowl_on_hand) : "—")}
        <div className="flex items-baseline justify-between gap-4 border-t border-gray-100 pt-1 font-semibold">
          <span className="text-gray-700">Variance</span>
          <span className={clsx("tabular-nums", varianceClass(row.variance))}>{formatVariance(row)}</span>
        </div>
      </div>

      {onPointB && (
        <div className="mt-2.5 space-y-1 border-t border-gray-100 pt-2.5">
          {row.pointb_physical != null && line("Physical", formatNumber(row.pointb_physical))}
          {!!row.pointb_held && line("Held (Suspense / QC)", `−${formatNumber(row.pointb_held)}`)}
          {!!row.pointb_committed && line("Committed to orders", `−${formatNumber(row.pointb_committed)}`)}
          {!!row.pointb_picked && line("Picked, not shipped", `−${formatNumber(row.pointb_picked)}`)}
          {row.pointb_on_hand != null && (
            <div className="flex items-baseline justify-between gap-4 font-semibold">
              <span className="text-gray-700">Available</span>
              <span className="tabular-nums text-gray-900">{formatNumber(row.pointb_on_hand)}</span>
            </div>
          )}
        </div>
      )}

      {note && <div className="mt-2.5 border-t border-gray-100 pt-2 text-[11px] leading-snug text-amber-700">{note}</div>}
      {row.variance != null && row.variance !== 0 && (
        <div className="mt-2 text-[10px] leading-snug text-gray-400">
          {row.variance > 0 ? "Point B holds more than Fishbowl thinks." : "Point B holds less than Fishbowl thinks."}
        </div>
      )}
    </div>,
    document.body,
  );
}

function statusVisuals(label: ReturnType<typeof getInventoryStatus>) {
  switch (label) {
    case "at risk":
      return {
        dot: "bg-red-500",
        rowBg: "bg-red-50",
        rowHover: "hover:bg-red-100/60",
      };
    case "needs review":
      return {
        dot: "bg-amber-400",
        rowBg: "",
        rowHover: "hover:bg-gray-50",
      };
    case "healthy":
      return {
        dot: "bg-green-500",
        rowBg: "",
        rowHover: "hover:bg-gray-50",
      };
    case "no demand":
      return {
        dot: "bg-gray-300",
        rowBg: "",
        rowHover: "hover:bg-gray-50",
      };
  }
}

export default function ForecastRow({
  row,
  periods,
  showBrand,
  brandSettings,
  onRowClick,
  onUpdateAvg,
  onUpdateOnOrder,
  onResetOnOrder,
}: Props) {
  const [onOrderText, setOnOrderText] = useState(formatNumber(row.on_order));
  const [avgText, setAvgText] = useState(formatNumber(row.avg_monthly_demand));
  // Where the hovered PB Available cell sits; null = variance card hidden.
  const [varianceAnchor, setVarianceAnchor] = useState<DOMRect | null>(null);

  useEffect(() => {
    setOnOrderText(formatNumber(row.on_order));
  }, [row.on_order]);

  useEffect(() => {
    setAvgText(formatNumber(row.avg_monthly_demand));
  }, [row.avg_monthly_demand]);

  const statusLabel = getInventoryStatus(
    row.on_hand,
    row.on_order,
    row.avg_monthly_demand,
    row.demand,
  );
  const seasonal = row.demand?.method === "seasonal";
  const visuals = statusVisuals(statusLabel);
  const now = useMemo(() => new Date(), []);
  const brandStyle = brandBadgeStyle(brandSettings?.primary_color);
  const brandTitle = brandSettings?.display_name?.trim() || row.brand;

  // Stop row-click navigation when the user clicks an editable cell.
  const stopRow = (e: React.MouseEvent) => e.stopPropagation();

  return (
    <tr
      onClick={() => onRowClick(row.part)}
      className={clsx(
        "border-b border-gray-100 transition cursor-pointer",
        visuals.rowBg,
        visuals.rowHover,
      )}
    >
      {/* Status dot */}
      <td className="px-2 py-2 text-center">
        <span
          title={statusLabel}
          className={clsx("inline-block h-2 w-2 rounded-full", visuals.dot)}
        />
      </td>

      {/* Part */}
      <td className="px-2 py-2 font-mono text-[11px] text-gray-500 whitespace-nowrap">
        {row.part}
      </td>

      {/* Name */}
      <td className="px-2 py-2 text-xs text-gray-900 font-medium">
        {row.display_name}
      </td>

      {/* Brand (optional) */}
      {showBrand && (
        <td className="px-2 py-2">
          <span
            className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium"
            style={brandStyle}
            title={brandTitle}
          >
            {row.brand}
          </span>
        </td>
      )}

      {/* Fragrance */}
      <td className="px-2 py-2 text-xs text-gray-500">
        {row.fragrance ?? "—"}
      </td>

      {/* On Hand — Point B, the count the forecast runs on */}
      <td
        className="px-2 py-2 text-right tabular-nums text-xs text-gray-700 whitespace-nowrap"
        onMouseEnter={(e) => {
          if (row.on_hand_source !== "pending") setVarianceAnchor(e.currentTarget.getBoundingClientRect());
        }}
        onMouseLeave={() => setVarianceAnchor(null)}
      >
        {varianceAnchor && <VarianceCard row={row} anchor={varianceAnchor} />}
        {row.on_hand_source === "pending" ? (
          <span className="text-gray-300">…</span>
        ) : row.pointb_on_hand != null ? (
          formatNumber(row.pointb_on_hand)
        ) : (
          <span className="text-gray-300">—</span>
        )}
        {row.on_hand_source === "fishbowl" && (
          <span className="ml-1 rounded bg-amber-50 px-1 text-[9px] font-medium text-amber-700">
            FB {formatNumber(row.on_hand)}
          </span>
        )}
      </td>

      {/* Fishbowl on hand */}
      <td className="px-2 py-2 text-right tabular-nums text-xs text-gray-500">
        {row.fishbowl_on_hand != null ? (
          formatNumber(row.fishbowl_on_hand)
        ) : (
          <span className="text-gray-300">—</span>
        )}
      </td>

      {/* On Order (editable). A typed figure sticks through Fishbowl syncs
          (amber) until ↺ puts Fishbowl's own number back. */}
      <td
        className="w-[1%] px-1.5 py-2 text-right"
        onClick={stopRow}
        title={
          row.on_order_override
            ? `Set by hand. Fishbowl says ${formatNumber(row.on_order_fishbowl ?? 0)}. Stays until reset.`
            : "From Fishbowl. Type a number to set it by hand."
        }
      >
        <div className="group/oo relative inline-block">
        <input
          type="text"
          inputMode="numeric"
          value={onOrderText}
          onChange={(e) => {
            setOnOrderText(e.target.value);
            onUpdateOnOrder(row.part, parseFormatted(e.target.value));
          }}
          onBlur={() => {
            const parsed = parseFormatted(onOrderText);
            setOnOrderText(formatNumber(parsed));
            onUpdateOnOrder(row.part, parsed);
          }}
          className={clsx(
            inputClass,
            row.on_order_override && "border-amber-200 bg-amber-50 font-semibold text-amber-800",
          )}
        />
        {row.on_order_override && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onResetOnOrder(row.part)}
            aria-label="Reset On Order to Fishbowl"
            title={`Reset to Fishbowl (${formatNumber(row.on_order_fishbowl ?? 0)})`}
            className="absolute -right-1 -top-1.5 hidden h-4 w-4 place-items-center rounded-full border border-amber-300 bg-white text-[10px] leading-none text-amber-700 shadow-sm group-hover/oo:grid"
          >
            ↺
          </button>
        )}
        </div>
      </td>

      {/* Avg / Mo — editable for flat rows; seasonal rows are forecast from
          their own history, so the cell shows the 12-month average read-only. */}
      <td
        className="w-[1%] px-1.5 py-2 text-right"
        onClick={stopRow}
        title={row.demand ? describeDemand(row.demand) : undefined}
      >
        {seasonal ? (
          <span className="inline-flex items-center justify-end gap-1 text-xs tabular-nums text-gray-700">
            {formatNumber(row.avg_monthly_demand)}
          </span>
        ) : (
          <input
            type="text"
            inputMode="numeric"
            value={avgText}
            onChange={(e) => {
              setAvgText(e.target.value);
              onUpdateAvg(row.part, parseFormatted(e.target.value));
            }}
            onBlur={() => {
              const parsed = parseFormatted(avgText);
              setAvgText(formatNumber(parsed));
              onUpdateAvg(row.part, parsed);
            }}
            className={inputClass}
          />
        )}
      </td>

      {/* Projection columns (monthly or quarterly, driven by periods prop) */}
      {periods.map((p, i) => {
        const v = project(row, p.index, now);
        // Sales expected in this period: the drop from the previous column.
        const before = i === 0 ? row.on_hand + row.on_order : project(row, periods[i - 1].index, now);
        return (
          <td
            key={i}
            title={`Expected sales: ${formatNumber(Math.round(before - v))}`}
            className={clsx(
              "px-2 py-2 text-right tabular-nums text-xs",
              colorFor(v, row.avg_monthly_demand),
            )}
          >
            {formatNumber(Math.round(v))}
          </td>
        );
      })}
    </tr>
  );
}
