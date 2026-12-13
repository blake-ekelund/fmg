"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import clsx from "clsx";
import { FilterIcon } from "@/components/ui/filterIcon";

export type GlassOption = {
  value: string;
  label: string;
  /** Extra words after the label, e.g. "(me)". */
  hint?: string;
  /** Tailwind background class for a small colour dot before the label. */
  dot?: string;
  /** A number shown at the end of the row, e.g. how many tasks it holds. */
  count?: number;
  /** Tailwind classes for that number when it should stand out. */
  countClass?: string;
};

/**
 * A filter that takes several picks at once: a glass button (.glass-btn)
 * that names what is picked and opens a list of tick boxes. Nothing picked
 * means no filter, unless `fallback` names what an empty pick falls back to
 * (a list that must always show something). The parent owns the picks.
 * The list opens with the cursor in a search box: type to narrow it, Enter
 * picks the only match, Escape closes.
 */
export default function GlassMultiSelect({
  icon,
  label,
  options,
  selected,
  onChange,
  align = "left",
  fallback,
}: {
  icon?: React.ReactNode;
  /** What is being filtered, e.g. "Owner". Shown when nothing is picked. */
  label: string;
  options: GlassOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  align?: "left" | "right";
  /** What is picked when nothing is: clearing, or unticking the last one, returns to this. */
  fallback?: string[];
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node))
        setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const picked = new Set(selected);
  const toggle = (value: string) => {
    const next = new Set(picked);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    // Keep the options' own order, whatever order they were ticked in.
    const values = options.filter((o) => next.has(o.value)).map((o) => o.value);
    onChange(values.length === 0 && fallback ? fallback : values);
  };
  // Changed from how it starts: lights the button and offers Clear.
  const changed = fallback
    ? selected.length !== fallback.length ||
      selected.some((v) => !fallback.includes(v))
    : selected.length > 0;

  const q = query.trim().toLowerCase();
  const shown = q
    ? options.filter((o) =>
        `${o.label} ${o.hint ?? ""}`.toLowerCase().includes(q),
      )
    : options;

  const summary =
    selected.length === 0
      ? label
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? selected[0])
        : `${label} · ${selected.length}`;

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className="glass-btn"
        data-active={changed}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {icon ?? <FilterIcon words={label} />}
        <span>{summary}</span>
        <ChevronDown
          size={14}
          className={clsx("opacity-60", open && "rotate-180")}
        />
      </button>

      {open && (
        <div
          className={clsx(
            "glass-menu absolute top-full z-40 mt-2 min-w-[13rem] p-1.5",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          <div className="relative mb-1">
            <Search
              size={12}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ink-subtle"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type to search…"
              aria-label={`Find in ${label}`}
              autoFocus
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown.length === 1)
                  toggle(shown[0].value);
              }}
              className="w-full rounded-lg border border-white bg-white/80 py-1.5 pl-7 pr-2 text-xs shadow-sm ring-1 ring-brand-900/8 placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-brand-500/40"
            />
          </div>
          <div
            role="listbox"
            aria-multiselectable="true"
            aria-label={label}
            className="max-h-72 overflow-y-auto"
          >
            {shown.map((o) => {
              const on = picked.has(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => toggle(o.value)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm text-ink-secondary transition hover:bg-brand-50/80 hover:text-ink"
                >
                  <span
                    className={clsx(
                      "flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition",
                      on
                        ? "border-brand-700 bg-brand-700 text-white"
                        : "border-brand-900/20 bg-white/70",
                    )}
                  >
                    {on && <Check size={11} strokeWidth={3} />}
                  </span>
                  {o.dot && (
                    <span
                      className={clsx("h-2 w-2 shrink-0 rounded-full", o.dot)}
                    />
                  )}
                  <span className="truncate">{o.label}</span>
                  {o.hint && (
                    <span className="text-xs text-ink-subtle">{o.hint}</span>
                  )}
                  {o.count !== undefined && (
                    <span
                      className={clsx(
                        "ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                        o.countClass ?? "bg-brand-900/6 text-ink-muted",
                      )}
                    >
                      {o.count}
                    </span>
                  )}
                </button>
              );
            })}
            {shown.length === 0 && (
              <p className="px-2.5 py-2 text-sm text-ink-subtle">
                {options.length ? "No matches" : "Nothing to pick yet."}
              </p>
            )}
          </div>
          {changed && (
            <button
              type="button"
              onClick={() => onChange(fallback ?? [])}
              className="mt-1 w-full rounded-lg border-t border-brand-900/8 px-2.5 py-2 text-left text-xs font-medium text-ink-muted transition hover:bg-brand-50/80 hover:text-ink"
            >
              {fallback ? "Reset" : "Clear"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
