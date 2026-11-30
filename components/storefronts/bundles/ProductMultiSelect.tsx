"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search, X } from "lucide-react";
import clsx from "clsx";
import { FIELD_CLS, fmtMoney } from "../discounts/shared";
import type { BundleProductOption } from "@/lib/bundles";

/** Compared without case or accents: the data mixes "Cypres" and "Cyprès". */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/**
 * Pick any number of products: type to narrow the list, tick as many as you
 * like, and it stays open until you're done. Arrow keys move, Enter ticks,
 * Escape closes, and Backspace on an empty box removes the last pick.
 */
export default function ProductMultiSelect({
  products,
  selected,
  onToggle,
  full,
  labelText,
}: {
  products: BundleProductOption[];
  /** Part numbers picked, in order. */
  selected: string[];
  onToggle: (p: BundleProductOption) => void;
  /** No room for more: only un-ticking is allowed. */
  full: boolean;
  labelText: string;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  const picked = useMemo(() => new Set(selected), [selected]);
  const byPart = useMemo(() => new Map(products.map((p) => [p.part, p])), [products]);
  const shown = useMemo(() => {
    const words = fold(query).split(/\s+/).filter(Boolean);
    return products
      .filter((p) => {
        const hay = fold(`${p.label} ${p.form} ${p.fragrance} ${p.part}`);
        return words.every((w) => hay.includes(w));
      })
      .sort((a, b) => a.form.localeCompare(b.form) || a.label.localeCompare(b.label));
  }, [products, query]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  // Keep the highlighted row in sight while arrowing.
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const toggle = (p: BundleProductOption) => {
    if (full && !picked.has(p.part)) return;
    onToggle(p);
    input.current?.focus();
  };

  return (
    <div ref={box}>
      <label htmlFor={id} className="mb-1 block text-xs font-medium text-ink-muted">
        {labelText}
      </label>
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={open && shown[active] ? `${id}-${shown[active].part}` : undefined}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (!open) return setOpen(true);
              if (shown.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (open && shown[active]) toggle(shown[active]);
            } else if (e.key === "Escape") {
              setOpen(false);
            } else if (e.key === "Tab") {
              setOpen(false);
            } else if (e.key === "Backspace" && !query && selected.length) {
              const last = byPart.get(selected[selected.length - 1]);
              if (last) onToggle(last);
            }
          }}
          placeholder={selected.length ? `${selected.length} selected. Type to find more` : "Type a product, scent or part number"}
          className={clsx(FIELD_CLS, "pl-9 pr-16")}
        />
        <div className="absolute right-1.5 top-1/2 flex -translate-y-1/2 items-center">
          {query ? (
            <button
              type="button"
              aria-label="Clear the search"
              onClick={() => {
                setQuery("");
                setActive(0);
                input.current?.focus();
              }}
              className="rounded p-1 text-ink-subtle hover:text-ink"
            >
              <X size={14} />
            </button>
          ) : null}
          <button
            type="button"
            tabIndex={-1}
            aria-label={open ? "Close the product list" : "Open the product list"}
            onClick={() => {
              setOpen((o) => !o);
              if (!open) input.current?.focus();
            }}
            className="rounded p-1 text-ink-subtle hover:text-ink"
          >
            <ChevronDown size={15} className={clsx("transition-transform", open && "rotate-180")} />
          </button>
        </div>

        {open ? (
          <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-lg border border-line bg-surface shadow-lg">
            <ul ref={list} id={`${id}-list`} role="listbox" aria-multiselectable="true" className="max-h-72 overflow-y-auto py-1">
              {shown.length === 0 ? (
                <li className="px-3 py-3 text-sm text-ink-muted">No retail product matches “{query.trim()}”.</li>
              ) : (
                shown.map((p, i) => {
                  const on = picked.has(p.part);
                  const blocked = full && !on;
                  return (
                    <li
                      key={p.part}
                      id={`${id}-${p.part}`}
                      data-i={i}
                      role="option"
                      aria-selected={on}
                      aria-disabled={blocked || undefined}
                      // Before the input loses focus, so the list stays open.
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => toggle(p)}
                      onMouseMove={() => setActive(i)}
                      className={clsx(
                        "flex items-center gap-2.5 px-3 py-2 text-sm",
                        blocked ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                        i === active && "bg-surface-sunken",
                      )}
                    >
                      <span
                        aria-hidden
                        className={clsx(
                          "grid h-4 w-4 shrink-0 place-items-center rounded border",
                          on ? "border-brand-900 bg-brand-900 text-white" : "border-line-strong",
                        )}
                      >
                        {on ? <Check size={11} strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-ink">{p.label}</span>
                      <span className="shrink-0 text-xs tabular-nums text-ink-muted">
                        {p.part}
                        {p.msrp != null ? ` · ${fmtMoney(p.msrp)}` : ""}
                      </span>
                    </li>
                  );
                })
              )}
            </ul>
            <div className="flex items-center justify-between gap-3 border-t border-line px-3 py-2 text-xs text-ink-muted">
              <span>
                {full
                  ? "A bundle can hold up to 24 pieces."
                  : `${shown.length} of ${products.length} products, ${selected.length} selected`}
              </span>
              <button type="button" onClick={() => setOpen(false)} className="font-medium text-ink hover:underline">
                Done
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
