"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import clsx from "clsx";
import { FilterIcon } from "@/components/ui/filterIcon";

type Option = { label: string; value: string };

/**
 * Compact multi-select dropdown styled to match the customers filter row:
 * a small button showing the selection summary, opening a searchable checkbox
 * list. Selection is a plain string[]; the parent owns the state.
 */
export default function MultiSelectFilter({
  selected,
  onChange,
  options,
  placeholder,
  searchPlaceholder = "Search…",
  noun = "selected",
  allLabel,
  title,
  icon,
}: {
  selected: string[];
  onChange: (values: string[]) => void;
  options: Option[];
  placeholder: string;
  searchPlaceholder?: string;
  noun?: string;
  /** Adds a first row that ticks every choice at once, e.g. "Missing anything". */
  allLabel?: string;
  title?: string;
  /** Shown before the label. Give it an icon-* class (app/globals.css) and it moves on hover.
      Left out, the filter picks one from its own words (components/ui/filterIcon). */
  icon?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function handle(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handle);
    return () => document.removeEventListener("mousedown", handle);
  }, [open]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const filtered = useMemo(() => {
    // A blank value is the old "Any …" entry of a single-choice list; here an
    // empty selection already means that.
    const real = options.filter((o) => o.value !== "");
    const q = query.trim().toLowerCase();
    if (!q) return real;
    return real.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  function toggle(value: string) {
    const next = new Set(selectedSet);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    onChange(Array.from(next));
  }

  const realCount = options.filter((o) => o.value !== "").length;
  const allOn = !!allLabel && realCount > 0 && selected.length === realCount;

  const label =
    selected.length === 0
      ? placeholder
      : allOn
        ? allLabel
        : selected.length === 1
        ? options.find((o) => o.value === selected[0])?.label ?? selected[0]
        : `${selected.length} ${noun}`;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        data-active={selected.length > 0}
        className="glass-btn w-full"
        title={title}
      >
        {icon ?? <FilterIcon words={`${placeholder} ${noun} ${title ?? ""} ${searchPlaceholder}`} />}
        <span className="truncate">{label}</span>
        <ChevronDown size={14} className={clsx("ml-auto opacity-60 transition-transform duration-200", open && "rotate-180")} />
      </button>

      {open && (
        <div className="glass-menu absolute left-0 top-full z-50 mt-2 w-56 overflow-hidden">
          <div className="border-b border-brand-900/8 p-2">
            <div className="relative">
              <Search
                size={12}
                className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-gray-400"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                // Open and type straight away; Enter picks the only match.
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter" && filtered.length === 1) toggle(filtered[0].value);
                  if (e.key === "Escape") setOpen(false);
                }}
                className="w-full rounded-lg border border-white bg-white/80 py-1.5 pl-7 pr-2 text-xs shadow-sm ring-1 ring-brand-900/8 placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/40"
              />
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto py-1">
            {allLabel && !query.trim() && realCount > 0 ? (
              <button
                type="button"
                onClick={() => onChange(allOn ? [] : options.filter((o) => o.value !== "").map((o) => o.value))}
                className="flex w-full items-center gap-2 border-b border-brand-900/8 px-3 py-1.5 text-left hover:bg-brand-50/80"
              >
                <span
                  className={clsx(
                    "flex h-3.5 w-3.5 items-center justify-center rounded border",
                    allOn ? "border-brand-700 bg-brand-700 text-white" : "border-gray-300",
                  )}
                >
                  {allOn && <Check size={10} strokeWidth={3} />}
                </span>
                <span className="text-xs font-medium text-gray-700">{allLabel}</span>
              </button>
            ) : null}
            {filtered.length === 0 ? (
              <div className="px-3 py-2 text-xs text-gray-400">No matches</div>
            ) : (
              filtered.map((o) => {
                const checked = selectedSet.has(o.value);
                return (
                  <button
                    key={o.value}
                    onClick={() => toggle(o.value)}
                    className="flex w-full items-center gap-2 px-3 py-1.5 text-left hover:bg-brand-50/80"
                  >
                    <span
                      className={clsx(
                        "flex h-3.5 w-3.5 items-center justify-center rounded border",
                        checked
                          ? "border-brand-700 bg-brand-700 text-white"
                          : "border-gray-300",
                      )}
                    >
                      {checked && <Check size={10} strokeWidth={3} />}
                    </span>
                    <span className="text-xs text-gray-700">{o.label}</span>
                  </button>
                );
              })
            )}
          </div>

          {selected.length > 0 && (
            <div className="border-t border-brand-900/8 p-2">
              <button
                onClick={() => onChange([])}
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
