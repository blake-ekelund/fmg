"use client";

/* ════════════════════════════════════════════════════════════
   "Copy from product…" for the Fragrance notes on a product page.

   Find another product by part number or name, see its Top / Mid /
   Dry notes, and bring them onto this product. Nothing is written
   here: `onCopy` hands the notes to the page, which saves them the
   same way as if they had been typed. When this product already
   has notes, the person sees both sets and has to say "Replace".
   ════════════════════════════════════════════════════════════ */

import { useEffect, useRef, useState } from "react";
import { Copy, Loader2, Search, X } from "lucide-react";

import { supabase } from "@/lib/supabaseClient";

export type FragranceNotes = { top?: string; mid?: string; dry?: string };

type Found = { part: string; name: string; notes: FragranceNotes };

const LABELS: [keyof FragranceNotes, string][] = [
  ["top", "Top"],
  ["mid", "Mid"],
  ["dry", "Dry"],
];

/** metafields.notes off a product row, as plain trimmed strings. */
export function notesOf(metafields: unknown): FragranceNotes {
  const raw = (metafields as { notes?: unknown } | null)?.notes;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: FragranceNotes = {};
  for (const [key] of LABELS) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === "string" && v.trim()) out[key] = v.trim();
  }
  return out;
}

const hasNotes = (n: FragranceNotes) => LABELS.some(([k]) => !!n[k]);

function NotesList({ notes }: { notes: FragranceNotes }) {
  return (
    <dl className="space-y-0.5 text-xs">
      {LABELS.map(([key, label]) => (
        <div key={key} className="flex gap-2">
          <dt className="w-8 shrink-0 text-gray-400">{label}</dt>
          <dd className="text-gray-700">{notes[key] || <span className="text-gray-300">(none)</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function CopyNotesFromProduct({
  currentPart,
  currentNotes,
  onCopy,
}: {
  /** This product: left out of the search. */
  currentPart: string;
  currentNotes: FragranceNotes;
  onCopy: (notes: FragranceNotes) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Found[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [picked, setPicked] = useState<Found | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Search by part number or name as they type.
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      // Commas and brackets would break the filter; they are never part of a part number or name search.
      const safe = q.replace(/[,()%*\\]/g, " ").trim();
      const { data, error } = await supabase
        .from("inventory_products")
        .select("part, display_name, metafields")
        .or(`part.ilike.%${safe}%,display_name.ilike.%${safe}%`)
        .neq("part", currentPart)
        .order("part", { ascending: true })
        .limit(12);
      if (cancelled) return;
      setSearching(false);
      if (error) {
        setSearchError("The product search didn't work. Check your connection and try again.");
        setResults([]);
        return;
      }
      setSearchError(null);
      setResults(
        ((data ?? []) as { part: string; display_name: string | null; metafields: unknown }[]).map((r) => ({
          part: r.part,
          name: r.display_name || r.part,
          notes: notesOf(r.metafields),
        })),
      );
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open, currentPart]);

  function close() {
    setOpen(false);
    setQuery("");
    setResults([]);
    setPicked(null);
    setSearchError(null);
  }

  const replacing = hasNotes(currentNotes);

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-brand-900/10 bg-white/75 px-2.5 py-1.5 text-xs font-medium text-gray-600 transition hover:border-brand-900/20 hover:text-gray-900 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Copy size={12} /> Copy from product…
      </button>
    );
  }

  return (
    <div className="w-full rounded-xl border border-brand-900/10 bg-white/80 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="text-xs font-medium text-gray-700">Copy fragrance notes from another product</div>
        <button type="button" onClick={close} aria-label="Close" className="text-gray-400 transition hover:text-gray-600">
          <X size={14} />
        </button>
      </div>

      {!picked ? (
        <>
          <div className="relative">
            <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                const next = e.target.value;
                setQuery(next);
                // Under two characters there is nothing to look up yet.
                const searchable = next.trim().length >= 2;
                setSearching(searchable);
                if (!searchable) setResults([]);
              }}
              placeholder="Part number or product name, e.g. 120-00-02"
              className="w-full rounded-lg border border-brand-900/10 bg-white py-2 pl-8 pr-8 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-brand-500/25"
            />
            {searching && <Loader2 size={13} className="absolute right-2.5 top-1/2 -translate-y-1/2 animate-spin text-gray-400" />}
          </div>

          {searchError && <p className="mt-2 text-xs text-red-600">{searchError}</p>}

          {query.trim().length >= 2 && !searching && !searchError && results.length === 0 && (
            <p className="mt-2 text-xs text-gray-500">No other product matches &ldquo;{query.trim()}&rdquo;.</p>
          )}

          {results.length > 0 && (
            <ul className="mt-2 max-h-56 divide-y divide-brand-900/5 overflow-y-auto rounded-lg border border-brand-900/8">
              {results.map((r) => {
                const has = hasNotes(r.notes);
                return (
                  <li key={r.part}>
                    <button
                      type="button"
                      disabled={!has}
                      onClick={() => setPicked(r)}
                      title={has ? undefined : "This product has no fragrance notes to copy"}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition enabled:hover:bg-brand-50/60 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="min-w-0">
                        <span className="font-mono text-gray-500">{r.part}</span>{" "}
                        <span className="text-gray-800">{r.name}</span>
                      </span>
                      <span className="shrink-0 text-[11px] text-gray-400">{has ? "Has notes" : "No notes"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      ) : (
        <div className="space-y-3">
          <div>
            <div className="mb-1 text-[11px] text-gray-500">
              Notes on <span className="font-mono">{picked.part}</span> {picked.name}
            </div>
            <NotesList notes={picked.notes} />
          </div>

          {replacing && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
              <div className="mb-1 text-[11px] font-medium text-amber-800">
                This product already has notes. Copying replaces them:
              </div>
              <NotesList notes={currentNotes} />
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setPicked(null)}
              className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-gray-500 transition hover:text-gray-800"
            >
              Pick a different product
            </button>
            <button
              type="button"
              onClick={() => {
                onCopy(picked.notes);
                close();
              }}
              className="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-brand-800"
            >
              {replacing ? "Replace with these notes" : "Copy these notes"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
