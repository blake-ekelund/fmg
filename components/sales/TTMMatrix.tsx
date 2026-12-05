"use client";

import { Fragment, useState } from "react";
import {
  ALLOWED_FRAGRANCES,
  OTHER_LABEL,
  TOP_PRODUCT_LIMIT,
  getTrailingMonths,
  formatMonthLabel,
  rowTTM,
  productGroup,
  productRowKey,
  productShortName,
  fmtMoney as fmt,
  type MatrixMode,
} from "./constants";

type Row = {
  month: string;
  productnum: string;
  display_name: string | null;
  fragrance: string | null;
  brand?: string | null;
  revenue: number;
};

type Line = { label: string; byMonth: Record<string, number> };

/**
 * What "Other" is made of in fragrance mode, so opening it reads as three or
 * four understandable groups instead of forty scent tags. Sassy carries its
 * own scent names, NI lip products carry flavour codes (COC, MIN…) and
 * displays carry "Base" / "Complete" — none of which are the eight named
 * fragrances, which is why they land here.
 */
const OTHER_GROUPS = ["Sassy", "Natural Inspirations lip", "Displays", "Everything else"] as const;

function otherGroup(r: Row): (typeof OTHER_GROUPS)[number] {
  const num = r.productnum ?? "";
  if (/^5\d\d-/.test(num)) return "Displays";
  if ((r.brand ?? "").toLowerCase() === "sassy") return "Sassy";
  if (/^22\d-/.test(num)) return "Natural Inspirations lip";
  return "Everything else";
}

/** Sum rows into one line per label, biggest first. */
function linesBy(rows: Row[], months: string[], label: (r: Row) => string): Line[] {
  const acc: Record<string, Line> = {};
  for (const r of rows) {
    const k = label(r);
    if (!acc[k]) acc[k] = { label: k, byMonth: {} };
    acc[k].byMonth[r.month] = (acc[k].byMonth[r.month] ?? 0) + r.revenue;
  }
  return Object.values(acc).sort((a, b) => rowTTM(months, b.byMonth) - rowTTM(months, a.byMonth));
}

/* ---------- COMPONENT ---------- */

export function Trailing12MonthMatrix({
  rows,
  mode,
  endYear,
  endMonth,
}: {
  rows: Row[];
  mode: MatrixMode;
  endYear: number;
  endMonth: number;
}) {
  const months = getTrailingMonths(endYear, endMonth);
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  /* ---------- CONFIG BASED ON MODE ---------- */

  const primaryKey = (r: Row) => {
    if (mode === "products") return productRowKey(r);
    const f = r.fragrance ?? "—";
    return ALLOWED_FRAGRANCES.has(f) ? f : OTHER_LABEL;
  };

  // A grouped row (Sassy, Lip Butter) opens to its products; any other product
  // opens to its fragrances.
  const detailKey = (r: Row) =>
    mode === "products"
      ? productGroup(r)
        ? productShortName(r.display_name)
        : r.fragrance ?? "—"
      : r.display_name ?? "Unknown";

  const headerLabel =
    mode === "products" ? "Sales by Product" : "Sales by Fragrance";

  // Products uses top 15; Fragrances uses whitelist (no top-N)
  const topLimit = mode === "products" ? TOP_PRODUCT_LIMIT : Infinity;

  /* ---------- TOP-LEVEL AGGREGATION ---------- */

  const totalsByPrimary = Object.values(
    rows.reduce<Record<string, { key: string; total: number }>>((acc, r) => {
      const key = primaryKey(r);
      if (!acc[key]) acc[key] = { key, total: 0 };
      acc[key].total += r.revenue;
      return acc;
    }, {})
  );

  const topKeys =
    mode === "products"
      ? new Set(
          totalsByPrimary
            .sort((a, b) => b.total - a.total)
            .slice(0, topLimit)
            .map((p) => p.key)
        )
      : new Set(Array.from(ALLOWED_FRAGRANCES).concat([OTHER_LABEL]));

  const primaryRows = rows.reduce<Record<string, { key: string; label: string; byMonth: Record<string, number> }>>((acc, r) => {
    const key = primaryKey(r);
    const bucket = topKeys.has(key) ? key : "__OTHER__"; // __OTHER__ only relevant in products mode

    if (!acc[bucket]) {
      acc[bucket] = {
        key: bucket,
        label: bucket === "__OTHER__" ? "Other" : key,
        byMonth: {},
      };
    }

    acc[bucket].byMonth[r.month] = (acc[bucket].byMonth[r.month] ?? 0) + r.revenue;
    return acc;
  }, {});

  const primaryList = Object.values(primaryRows);

  const normalItems =
    mode === "products"
      ? primaryList
          .filter((p) => p.key !== "__OTHER__")
          .sort((a, b) => rowTTM(months, b.byMonth) - rowTTM(months, a.byMonth))
      : [
          // fixed order whitelist
          ...Array.from(ALLOWED_FRAGRANCES).map((f) => {
            const found = primaryList.find((p) => p.label === f);
            return (
              found ?? {
                key: f,
                label: f,
                byMonth: {},
              }
            );
          }),
        ];

  const otherRow =
    mode === "products"
      ? primaryList.find((p) => p.key === "__OTHER__")
      : primaryList.find((p) => p.label === OTHER_LABEL) ?? {
          key: OTHER_LABEL,
          label: OTHER_LABEL,
          byMonth: {},
        };

  /* ---------- TOTALS ---------- */

  const totalsByMonth = months.map((m) =>
    rows.reduce((sum, r) => (r.month === m ? sum + r.revenue : sum), 0)
  );

  const ttmTotal = totalsByMonth.reduce((a, b) => a + b, 0);

  /* ---------- WHAT'S INSIDE "OTHER" ---------- */

  const OTHER_KEY = "__OTHER_ROW__";
  const otherOpen = expandedKey === OTHER_KEY;
  // Products mode: every product past the top 15. Fragrance mode: every sale
  // whose tag isn't one of the eight named fragrances.
  const otherRows = otherOpen
    ? rows.filter((r) => (mode === "products" ? !topKeys.has(primaryKey(r)) : primaryKey(r) === OTHER_LABEL))
    : [];
  const otherSections: { title: string | null; total: Line | null; lines: Line[] }[] = !otherOpen
    ? []
    : mode === "products"
      ? [{ title: null, total: null, lines: linesBy(otherRows, months, (r) => r.display_name ?? "Unknown") }]
      : OTHER_GROUPS.map((g) => {
          const inGroup = otherRows.filter((r) => otherGroup(r) === g);
          return {
            title: g as string,
            total: linesBy(inGroup, months, () => g)[0] ?? null,
            lines: linesBy(inGroup, months, (r) => r.fragrance ?? "No fragrance set"),
          };
        }).filter((sec) => sec.lines.length > 0);

  /* ---------- RENDER ---------- */

  return (
    <div className="max-h-[70vh] overflow-auto rounded-xl border border-gray-200 bg-white">
      <table className="w-full min-w-max text-xs">
        <thead className="sticky top-0 z-20 bg-gray-50">
          <tr>
            <th className="sticky left-0 z-30 bg-gray-50 px-3 py-2.5 text-left text-[10px] font-medium text-gray-500 uppercase tracking-wider" style={{ width: 260 }}>
              {headerLabel}
            </th>

            {months.map((m) => (
              <th key={m} className="px-3 py-2.5 text-right text-[10px] font-medium text-gray-500 uppercase tracking-wider">
                {formatMonthLabel(m)}
              </th>
            ))}

            <th className="px-3 py-2.5 text-right text-[10px] font-semibold text-gray-900 uppercase tracking-wider">TTM</th>
          </tr>
        </thead>

        <tbody>
          {/* ---------- PRIMARY ROWS ---------- */}
          {normalItems.map((p) => {
            const isOpen = expandedKey === p.key;
            const ttm = rowTTM(months, p.byMonth);

            return (
              <Fragment key={p.key}>
                <tr
                  className="hover:bg-gray-50 cursor-pointer border-b border-gray-100 transition-colors"
                  onClick={() => setExpandedKey(isOpen ? null : p.key)}
                >
                  <td className="sticky left-0 z-10 bg-white px-3 py-2.5" style={{ width: 260 }}>
                    <div className="flex items-center gap-2">
                      <span className="text-gray-400 text-[10px]">{isOpen ? "▾" : "▸"}</span>
                      <span className="font-medium text-gray-900">{p.label}</span>
                    </div>
                  </td>

                  {months.map((m) => (
                    <td key={m} className="px-3 py-2.5 text-right tabular-nums text-gray-600">
                      {p.byMonth[m] ? fmt(p.byMonth[m]) : "—"}
                    </td>
                  ))}

                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-gray-900">{fmt(ttm)}</td>
                </tr>

                {/* ---------- DETAIL ROWS ---------- */}
                {isOpen &&
                  Object.values(
                    rows
                      .filter((r) => primaryKey(r) === p.label)
                      .reduce<Record<string, { label: string; byMonth: Record<string, number> }>>((acc, r) => {
                        const d = detailKey(r);
                        if (!acc[d]) acc[d] = { label: d, byMonth: {} };
                        acc[d].byMonth[r.month] = (acc[d].byMonth[r.month] ?? 0) + r.revenue;
                        return acc;
                      }, {})
                  )
                    .sort((a, b) => rowTTM(months, b.byMonth) - rowTTM(months, a.byMonth))
                    .map((d) => {
                      const dttm = rowTTM(months, d.byMonth);

                      return (
                        <tr key={`${p.key}-${d.label}`} className="bg-gray-50/60 border-b border-gray-50">
                          <td
                            className="sticky left-0 z-10 bg-gray-50/60 pl-9 pr-3 py-1.5 text-[11px] text-gray-500"
                            style={{ width: 260 }}
                          >
                            {d.label}
                          </td>

                          {months.map((m) => (
                            <td key={m} className="px-3 py-1.5 text-right text-[11px] tabular-nums text-gray-500">
                              {d.byMonth[m] ? fmt(d.byMonth[m]) : "—"}
                            </td>
                          ))}

                          <td className="px-3 py-1.5 text-right text-[11px] tabular-nums text-gray-600">{fmt(dttm)}</td>
                        </tr>
                      );
                    })}
              </Fragment>
            );
          })}

          {/* ---------- OTHER (ALWAYS SECOND TO LAST) ---------- */}
          {otherRow && (
            <tr
              className="bg-gray-50 border-b border-gray-200 cursor-pointer hover:bg-gray-100 transition-colors"
              onClick={() => setExpandedKey(otherOpen ? null : OTHER_KEY)}
            >
              <td className="sticky left-0 z-10 bg-gray-50 px-3 py-2.5 font-medium text-gray-700" style={{ width: 260 }}>
                <div className="flex items-center gap-2">
                  <span className="text-gray-400 text-[10px]">{otherOpen ? "▾" : "▸"}</span>
                  <span>Other</span>
                </div>
              </td>

              {months.map((m) => (
                <td key={m} className="px-3 py-2.5 text-right tabular-nums text-gray-600">
                  {otherRow.byMonth[m] ? fmt(otherRow.byMonth[m]) : "—"}
                </td>
              ))}

              <td className="px-3 py-2.5 text-right tabular-nums font-medium text-gray-700">{fmt(rowTTM(months, otherRow.byMonth))}</td>
            </tr>
          )}

          {otherSections.map((sec) => (
            <Fragment key={sec.title ?? "all"}>
              {sec.title && sec.total && (
                <tr className="bg-gray-50/60 border-b border-gray-100">
                  <td className="sticky left-0 z-10 bg-gray-50 pl-9 pr-3 py-2 text-[11px] font-semibold text-gray-700" style={{ width: 260 }}>
                    {sec.title}
                  </td>
                  {months.map((m) => (
                    <td key={m} className="px-3 py-2 text-right text-[11px] font-medium tabular-nums text-gray-700">
                      {sec.total!.byMonth[m] ? fmt(sec.total!.byMonth[m]) : "—"}
                    </td>
                  ))}
                  <td className="px-3 py-2 text-right text-[11px] font-semibold tabular-nums text-gray-700">
                    {fmt(rowTTM(months, sec.total.byMonth))}
                  </td>
                </tr>
              )}
              {sec.lines.map((d) => (
                <tr key={`${sec.title ?? "all"}-${d.label}`} className="bg-gray-50/60 border-b border-gray-50">
                  <td
                    className={`sticky left-0 z-10 bg-gray-50 ${sec.title ? "pl-14" : "pl-9"} pr-3 py-1.5 text-[11px] text-gray-500`}
                    style={{ width: 260 }}
                  >
                    {d.label}
                  </td>
                  {months.map((m) => (
                    <td key={m} className="px-3 py-1.5 text-right text-[11px] tabular-nums text-gray-500">
                      {d.byMonth[m] ? fmt(d.byMonth[m]) : "—"}
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right text-[11px] tabular-nums text-gray-600">{fmt(rowTTM(months, d.byMonth))}</td>
                </tr>
              ))}
            </Fragment>
          ))}

          {/* ---------- TOTAL SALES (ALWAYS LAST) ---------- */}
          <tr className="sticky bottom-0 z-20 bg-gray-900 text-white">
            <td className="sticky left-0 z-30 bg-gray-900 px-3 py-3 font-semibold" style={{ width: 260 }}>
              Total Sales
            </td>

            {totalsByMonth.map((v, i) => (
              <td key={i} className="px-3 py-3 text-right tabular-nums font-medium">
                {fmt(v)}
              </td>
            ))}

            <td className="px-3 py-3 text-right tabular-nums font-semibold">{fmt(ttmTotal)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
