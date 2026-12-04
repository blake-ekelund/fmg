"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import clsx from "clsx";

export type CatalogPart = { part: string; name: string };

/** How many matches the list shows at once — type more to narrow it. */
const SHOWN = 10;

/** Compared without case or accents: the data mixes "Cypres" and "Cyprès". */
const fold = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();

/**
 * Pick one catalog part by typing its number or name. The list shows the ten
 * closest matches (part numbers that start with what was typed come first);
 * arrow keys move, Enter picks, Escape closes the list. Anything typed is
 * kept as the value, so a part that isn't in the catalog can still be entered.
 */
export default function PartCombobox({
  parts,
  value,
  onChange,
  label,
  autoFocus,
  disabled,
}: {
  parts: CatalogPart[];
  value: string;
  onChange: (value: string) => void;
  /** Read by screen readers; the box has no visible label of its own. */
  label: string;
  autoFocus?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const hay = useMemo(() => parts.map((p) => ({ p, part: fold(p.part), text: fold(`${p.part} ${p.name}`) })), [parts]);
  const { shown, total } = useMemo(() => {
    const q = fold(value.trim());
    const words = q.split(/\s+/).filter(Boolean);
    const hits = hay.filter((h) => words.every((w) => h.text.includes(w)));
    // A part number that starts with what was typed beats a match in the name.
    const ranked = q ? [...hits.filter((h) => h.part.startsWith(q)), ...hits.filter((h) => !h.part.startsWith(q))] : hits;
    return { shown: ranked.slice(0, SHOWN).map((h) => h.p), total: hits.length };
  }, [hay, value]);

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const pick = (p: CatalogPart) => {
    onChange(p.part);
    setOpen(false);
  };
  // Typed exactly a part number: nothing left to choose.
  const exact = shown.length === 1 && shown[0].part.toLowerCase() === value.trim().toLowerCase();
  const listOpen = open && !disabled && !exact;

  return (
    <div ref={box} className="relative">
      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
      <input
        id={id}
        role="combobox"
        aria-label={label}
        aria-expanded={listOpen}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={listOpen && shown[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        autoFocus={autoFocus}
        disabled={disabled}
        maxLength={70}
        value={value}
        placeholder="Part number or name"
        onChange={(e) => {
          onChange(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (!listOpen) return setOpen(true);
            if (shown.length) setActive((i) => (i + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
          } else if (e.key === "Enter" && listOpen && shown[active]) {
            e.preventDefault(); // pick, don't submit the form
            pick(shown[active]);
          } else if (e.key === "Escape" && listOpen) {
            e.stopPropagation(); // close the list, not the dialog
            setOpen(false);
          } else if (e.key === "Tab") {
            setOpen(false);
          }
        }}
        className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink placeholder:text-ink-subtle focus:border-brand-400 focus:outline-none disabled:opacity-60"
      />
      {listOpen ? (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 overflow-hidden rounded-lg border border-line bg-surface shadow-lg">
          <ul id={`${id}-list`} role="listbox" className="py-1">
            {shown.length === 0 ? (
              <li className="px-3 py-2.5 text-sm text-ink-muted">
                No catalog part matches “{value.trim()}”. You can still save it as typed.
              </li>
            ) : (
              shown.map((p, i) => (
                <li
                  key={p.part}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // Before the input loses focus, so the pick lands.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(p)}
                  onMouseMove={() => setActive(i)}
                  className={clsx("flex cursor-pointer items-baseline gap-3 px-3 py-1.5 text-sm", i === active && "bg-surface-sunken")}
                >
                  <span className="shrink-0 font-medium tabular-nums text-ink">{p.part}</span>
                  <span className="min-w-0 flex-1 truncate text-ink-muted">{p.name}</span>
                </li>
              ))
            )}
          </ul>
          {total > shown.length ? (
            <div className="border-t border-line px-3 py-1.5 text-xs text-ink-muted">
              Showing {shown.length} of {total.toLocaleString()}. Keep typing to narrow it down.
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
