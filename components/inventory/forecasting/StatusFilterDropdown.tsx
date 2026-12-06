"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import SlidersIcon from "@/components/ui/SlidersIcon";
import clsx from "clsx";
import { InventoryStatus } from "./types";

/**
 * Mobile's replacement for the status pill row.
 *
 * Five pills don't fit a phone, and unlike the pills this is genuinely
 * multi-select — "at risk plus review" is the question someone actually asks
 * when deciding what to reorder, and the pills could never express it.
 *
 * An empty selection means "all", which keeps the cleared state and the
 * everything state as one thing rather than two that can disagree.
 *
 * The menu opens with the cursor in a search box: type to narrow the list,
 * Enter picks the only match, Escape closes.
 */

export type StatusOption = {
  value: InventoryStatus;
  label: string;
  /** Dot colour, matched to the desktop pills so the two read as one system. */
  dotClass: string;
};

type Props = {
  options: StatusOption[];
  selected: Set<InventoryStatus>;
  counts: Record<InventoryStatus, number>;
  totalCount: number;
  onChange: (next: Set<InventoryStatus>) => void;
  className?: string;
};

export default function StatusFilterDropdown({
  options,
  selected,
  counts,
  totalCount,
  onChange,
  className,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onPointer(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(value: InventoryStatus) {
    const next = new Set(selected);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange(next);
  }

  const q = query.trim().toLowerCase();
  const shown = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  const label =
    selected.size === 0
      ? "All statuses"
      : selected.size === 1
        ? (options.find((o) => selected.has(o.value))?.label ?? "1 status")
        : `${selected.size} statuses`;

  const shownCount = selected.size === 0
    ? totalCount
    : options.reduce((s, o) => (selected.has(o.value) ? s + counts[o.value] : s), 0);

  return (
    <div ref={ref} className={clsx("relative", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="true"
        className="glass-btn w-full"
        data-active={selected.size > 0}
      >
        <SlidersIcon size={15} className="shrink-0" />
        <span className="truncate">{label}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1">
          <span className="rounded-full bg-brand-900/8 px-1.5 py-0.5 text-[10px] leading-none tabular-nums text-gray-500">
            {shownCount}
          </span>
          <ChevronDown
            size={14}
            className={clsx("opacity-60", open && "rotate-180")}
          />
        </span>
      </button>

      {open && (
        <div className="glass-menu absolute left-0 right-0 z-30 mt-2 overflow-hidden">
          <div className="border-b border-brand-900/8 p-2">
            <div className="relative">
              <Search size={12} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type a status…"
                aria-label="Type a status"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter" && shown.length === 1) toggle(shown[0].value);
                }}
                className="w-full rounded-lg border border-white bg-white/80 py-1.5 pl-7 pr-2 text-xs shadow-sm ring-1 ring-brand-900/8 placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/40"
              />
            </div>
          </div>

          <div className="py-1">
            {shown.length === 0 ? (
              <div className="px-3 py-2 text-xs text-gray-400">No matches</div>
            ) : (
              shown.map((o) => {
                const on = selected.has(o.value);
                return (
                  <button
                    key={o.value}
                    type="button"
                    onClick={() => toggle(o.value)}
                    aria-pressed={on}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-brand-50/80"
                  >
                    <span
                    className={clsx(
                      "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
                      on ? "border-brand-700 bg-brand-700 text-white" : "border-gray-300",
                    )}
                  >
                    {on && <Check size={10} strokeWidth={3} />}
                  </span>
                    <span className={clsx("h-2 w-2 shrink-0 rounded-full", o.dotClass)} />
                    <span className="flex-1 text-xs capitalize text-gray-700">{o.label}</span>
                    <span className="text-xs tabular-nums text-gray-400">{counts[o.value]}</span>
                  </button>
                );
              })
            )}
          </div>

          {selected.size > 0 && (
            <div className="border-t border-brand-900/8 p-2">
              <button
                type="button"
                onClick={() => onChange(new Set())}
                className="w-full rounded-md px-2 py-1.5 text-xs font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-900"
              >
                Clear selection
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
