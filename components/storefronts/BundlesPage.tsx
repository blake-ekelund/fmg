"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { SHIFT_SELECT_HINT, setMany, useShiftSelect } from "@/lib/useShiftSelect";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronRight, ExternalLink, ImageOff, Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import { TableSkeleton } from "@/components/Skeletons";
import { useBrand } from "@/components/BrandContext";
import {
  BUNDLE_STATUS_LABEL,
  easternToday,
  photoShows,
  piecesPrice,
  type Bundle,
  type BundleProductOption,
  type BundleStatus,
} from "@/lib/bundles";
import { bundleNeeds, withDraft, type BundleSet } from "@/lib/bundleSets";
import { FIELD_CLS, fmtMoney } from "./discounts/shared";

const glassSelect = "glass-input shrink-0 cursor-pointer px-3 text-sm font-medium text-ink-secondary";
import { AddScentDialog, NewSetDialog } from "./bundles/NewSetDialog";
import ViewOnlyBadge, { useCanEditCatalog } from "@/components/ViewOnlyBadge";
import {
  BundleApiError,
  Dialog,
  MigrationNote,
  STATUS_CHIP,
  STATUS_CHOICES,
  STORES_WITH_BUNDLES,
  STORE_SITE,
  StockLine,
  btnLine,
  btnPrimary,
  bundleApi,
  errorText,
  labelCls,
  type BundleData,
} from "./bundles/shared";

/**
 * Catalog → Bundles. A predetermined grouping of products that saves a
 * percentage when bought together — website only, retail only. Nothing is
 * created in Products or Fishbowl: the storefront spots the grouping in a bag
 * and orders arrive as their real parts.
 *
 * One table, grouped by set ("Sink Set"), a row for each scent. Status and the
 * percentage are edited right here, one row or many; the rest opens the editor.
 */
type Group = { key: string; set: BundleSet | null; name: string; rows: Bundle[] };

const CLOSED_KEY = "fmg.bundles.closed";
/** The status filter's extra row: bundles missing something, or with unpublished changes. */
const NEEDS = "needs";
/** The set filter's row for bundles that belong to no set. */
const NO_SET = "__single__";

export default function BundlesPage() {
  const router = useRouter();
  const { brand: storeFilter } = useBrand(); // "all" | "Sassy" | "NI"
  const [data, setData] = useState<BundleData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsMigration, setNeedsMigration] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // Each filter holds every choice ticked; none ticked means all.
  const [status, setStatus] = useState<string[]>([]);
  const [setSel, setSetSel] = useState<string[]>([]);
  const [closed, setClosed] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<string[]>([]);
  const [bulkPct, setBulkPct] = useState("");
  const [dialog, setDialog] = useState<"set" | "single" | { add: BundleSet } | { rename: BundleSet } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await bundleApi<BundleData>(""));
      setError(null);
      setNeedsMigration(false);
    } catch (e) {
      setNeedsMigration(e instanceof BundleApiError && e.needsMigration);
      setError(errorText(e));
    }
  }, []);

  useEffect(() => {
    void load();
    try {
      setClosed(JSON.parse(localStorage.getItem(CLOSED_KEY) ?? "[]"));
    } catch {
      /* private mode: all open */
    }
  }, [load]);

  const toggleGroup = (key: string) =>
    setClosed((c) => {
      const next = c.includes(key) ? c.filter((k) => k !== key) : [...c, key];
      try {
        localStorage.setItem(CLOSED_KEY, JSON.stringify(next));
      } catch {
        /* private mode */
      }
      return next;
    });

  const products = data?.products ?? [];
  const groups = useMemo<Group[]>(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    const shown = data.bundles.filter((b) => {
      if (storeFilter !== "all" && b.brand !== storeFilter) return false;
      if (status.length && !status.some((k) => (k === NEEDS ? bundleNeeds(b).length > 0 || !!b.draft : b.status === k))) return false;
      const set = data.sets.find((s) => s.id === b.set_id);
      if (setSel.length && !setSel.includes(set ? set.id : NO_SET)) return false;
      return !q || [b.name, b.slug, set?.name ?? "", ...b.slots.map((s) => s.name)].join(" ").toLowerCase().includes(q);
    });
    const out: Group[] = data.sets
      .filter((s) => storeFilter === "all" || s.brand === storeFilter)
      .map((set) => ({ key: set.id, set, name: set.name, rows: shown.filter((b) => b.set_id === set.id) }))
      // A set with no scents yet still shows, until something narrows the list.
      .filter((g) => g.rows.length || (!q && !status.length && !setSel.length));
    const solo = shown.filter((b) => !b.set_id || !data.sets.some((s) => s.id === b.set_id));
    if (solo.length) out.push({ key: "single", set: null, name: data.sets.length ? "Single bundles" : "All bundles", rows: solo });
    return out;
  }, [data, query, status, setSel, storeFilter]);

  const visible = groups.flatMap((g) => g.rows.map((b) => b.id));
  const chosen = picked.filter((id) => visible.includes(id));
  // Shift + click does the same to every bundle showing between the last box
  // and this one. Bundles inside a closed set aren't showing, so they're skipped.
  const { noteClick, rangeFor } = useShiftSelect();
  const showing = groups.filter((g) => !closed.includes(g.key)).flatMap((g) => g.rows.map((b) => b.id));
  const pick = (id: string, on: boolean) => {
    const ids = rangeFor(id, showing);
    setPicked((p) => [...setMany(new Set(p), ids, on)]);
  };

  async function change(ids: string[], patch: { status?: BundleStatus; percent_off?: number | null }) {
    setBusy((b) => [...b, ...ids]);
    setError(null);
    setNotice(null);
    try {
      await bundleApi("", "PATCH", { ids, patch });
      await load();
      if (ids.length > 1) setNotice(`Changed ${ids.length} bundles.`);
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    } finally {
      setBusy((b) => b.filter((id) => !ids.includes(id)));
    }
  }

  const done = (message: string) => {
    setDialog(null);
    setNotice(message);
    void load();
  };

  async function removeSet(set: BundleSet) {
    try {
      await bundleApi(`/sets?id=${set.id}`, "DELETE");
      done(`Deleted ${set.name}.`);
    } catch (e) {
      setError(errorText(e));
    }
  }

  const canEdit = useCanEditCatalog(); // customer care sees bundles but never changes them
  const ready = !!data?.setsReady && canEdit;
  const inStore = data ? data.bundles.filter((b) => storeFilter === "all" || b.brand === storeFilter) : [];
  const missing = inStore.filter((b) => bundleNeeds(b).length > 0 || !!b.draft).length;
  const setsHere = data ? data.sets.filter((s) => storeFilter === "all" || s.brand === storeFilter) : [];
  const hasSingles = !!data && inStore.some((b) => !b.set_id || !data.sets.some((s) => s.id === b.set_id));
  const filtersOn = query.trim() !== "" || status.length + setSel.length > 0;

  return (
    <div className="w-full space-y-3 px-4 py-4 md:px-8 md:py-5">
      <PageMeta
        title="Bundles"
        description="Products that save a percentage when bought together. Website and retail only — nothing is added to Products or Fishbowl."
      />

      {needsMigration ? <MigrationNote text="Bundles ship with a pending database update." /> : null}
      {data && !data.setsReady ? <MigrationNote text="Until then this list can be read but not changed." /> : null}
      {error && !needsMigration ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div> : null}
      {notice ? <div className="rounded-xl border border-white/90 bg-white/70 px-4 py-3 text-sm text-ink-secondary shadow-sm">{notice}</div> : null}

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative w-full max-w-xs">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search bundles or products" aria-label="Search bundles" className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle" />
        </div>
        <MultiSelectFilter
          selected={status}
          onChange={setStatus}
          options={[
            ...STATUS_CHOICES.map((k) => ({ value: k as string, label: `${BUNDLE_STATUS_LABEL[k]} (${inStore.filter((x) => x.status === k).length})` })),
            { value: NEEDS, label: `Needs something (${missing})` },
          ]}
          placeholder="Every status"
          searchPlaceholder="Type a status…"
          noun="statuses"
        />
        {setsHere.length ? (
          <MultiSelectFilter
            selected={setSel}
            onChange={setSetSel}
            options={[
              ...setsHere.map((x) => ({ value: x.id, label: x.name })),
              ...(hasSingles ? [{ value: NO_SET, label: "Single bundles" }] : []),
            ]}
            placeholder="Every set"
            searchPlaceholder="Type a set…"
            noun="sets"
          />
        ) : null}
        {filtersOn ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              setStatus([]);
              setSetSel([]);
            }}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
          >
            <X size={12} /> Clear filters
          </button>
        ) : null}
        <div className={clsx("ml-auto flex gap-2", !canEdit && "hidden")}>
          <button type="button" disabled={!ready} onClick={() => setDialog("single")} className="glass-btn disabled:opacity-50">
            <Plus size={15} className="icon-turn" /> Single bundle
          </button>
          <button type="button" disabled={!ready} onClick={() => setDialog("set")} className="glass-btn glass-btn-primary disabled:opacity-50">
            <Plus size={15} className="icon-turn" /> New set
          </button>
        </div>
        {canEdit ? null : <span className="ml-auto"><ViewOnlyBadge /></span>}
      </div>

      {canEdit && chosen.length ? (
        <div className="glass-menu sticky top-2 z-20 flex flex-wrap items-center gap-3 px-4 py-2 text-sm text-ink">
          <span className="font-medium">{chosen.length} chosen</span>
          <select
            value=""
            aria-label="Set status"
            disabled={!!busy.length}
            onChange={async (e) => {
              if (await change(chosen, { status: e.target.value as BundleStatus })) setPicked([]);
            }}
            className={glassSelect}
          >
            <option value="">Set status…</option>
            {STATUS_CHOICES.map((s) => (
              <option key={s} value={s}>
                {BUNDLE_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <form
            className="flex items-center gap-1.5"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await change(chosen, { percent_off: Number(bulkPct) })) {
                setBulkPct("");
                setPicked([]);
              }
            }}
          >
            <input inputMode="decimal" value={bulkPct} onChange={(e) => setBulkPct(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="15" aria-label="Percent off" className="glass-input w-16 px-3" />
            % off
            <button type="submit" disabled={!bulkPct || !!busy.length} className="glass-btn disabled:opacity-50">
              Apply
            </button>
          </form>
          {busy.length ? <Loader2 size={14} className="animate-spin" /> : null}
          <button type="button" onClick={() => setPicked([])} className="ml-auto text-ink-muted hover:text-ink">
            Clear
          </button>
        </div>
      ) : null}

      <div className="glass-card overflow-x-auto">
        {!data && error ? (
          <p className="px-5 py-8 text-sm text-ink-muted">Couldn&apos;t load the bundles.</p>
        ) : !data ? (
          <div role="status">
            <span className="sr-only">Loading bundles…</span>
            <table className="w-full min-w-[62rem] table-fixed text-left text-sm">
              <TableSkeleton cols={8} />
            </table>
          </div>
        ) : groups.length === 0 ? (
          <p className="px-5 py-8 text-sm text-ink-muted">
            {data.bundles.length
              ? storeFilter !== "all" && !data.bundles.some((b) => b.brand === storeFilter)
                ? `The store filter in the top bar is set to ${storeFilter}, which has no bundles. Choose All or NI to see them.`
                : "Nothing matches. Clear the filters to see every bundle."
              : "No bundles yet. Start with New set."}
          </p>
        ) : (
          <table className="w-full min-w-[62rem] table-fixed text-left text-sm">
            <colgroup>
              <col className="w-10" />
              <col />
              <col className="w-36" />
              <col className="w-28" />
              <col className="w-32" />
              <col className="w-36" />
              <col className="w-52" />
              <col className="w-20" />
            </colgroup>
            <thead className="glass-table-head text-[10px] uppercase tracking-wider text-ink-muted">
              <tr>
                <th className="px-3 py-2.5">
                  <input
                    type="checkbox"
                    aria-label="Choose all"
                    checked={visible.length > 0 && chosen.length === visible.length}
                    onChange={(e) => setPicked(e.target.checked ? visible : [])}
                  />
                </th>
                {["Bundle", "Status", "% off", "Price", "Stock for", "Needs", ""].map((h, i) => (
                  <th key={i} className="px-3 py-2.5 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => {
              const shut = closed.includes(g.key);
              const ids = g.rows.map((b) => b.id);
              const on = ids.filter((id) => picked.includes(id)).length;
              return (
                <tbody key={g.key} className="border-b border-brand-900/8 last:border-b-0">
                  <tr className="bg-brand-50/50">
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        aria-label={`Choose all of ${g.name}`}
                        checked={ids.length > 0 && on === ids.length}
                        ref={(el) => {
                          if (el) el.indeterminate = on > 0 && on < ids.length;
                        }}
                        onChange={(e) => setPicked((p) => (e.target.checked ? [...new Set([...p, ...ids])] : p.filter((id) => !ids.includes(id))))}
                      />
                    </td>
                    <td colSpan={7} className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <button type="button" aria-expanded={!shut} onClick={() => toggleGroup(g.key)} className="flex min-w-0 items-center gap-1.5 font-semibold text-ink">
                          {shut ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
                          <span className="truncate">{g.name}</span>
                        </button>
                        <span className="shrink-0 text-xs text-ink-muted">{groupLine(g)}</span>
                        {g.set && canEdit ? (
                          <span className="ml-auto flex shrink-0 gap-1">
                            <button type="button" onClick={() => setDialog({ rename: g.set! })} className="rounded-lg px-2 py-1 text-xs text-ink-muted hover:bg-white/80 hover:text-ink">
                              Rename
                            </button>
                            {data.bundles.some((b) => b.set_id === g.set!.id) ? (
                              <button type="button" onClick={() => setDialog({ add: g.set! })} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ink hover:bg-white/80">
                                <Plus size={12} /> Add a scent
                              </button>
                            ) : (
                              <button type="button" onClick={() => void removeSet(g.set!)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-ink-muted hover:bg-red-50 hover:text-red-700">
                                <Trash2 size={12} /> Delete empty set
                              </button>
                            )}
                          </span>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {shut
                    ? null
                    : g.rows.map((b) => (
                        <Row
                          key={b.id}
                          b={b}
                          products={products}
                          ready={ready}
                          busy={busy.includes(b.id)}
                          picked={picked.includes(b.id)}
                          onPick={(v) => pick(b.id, v)}
                          onPickClick={noteClick}
                          onChange={(patch) => change([b.id], patch)}
                        />
                      ))}
                </tbody>
              );
            })}
          </table>
        )}
      </div>

      {dialog === "set" ? <NewSetDialog products={products} bundles={data!.bundles} onDone={done} onClose={() => setDialog(null)} /> : null}
      {dialog === "single" ? <SingleDialog onMade={(id) => router.push(`/storefronts/bundles/${id}`)} onClose={() => setDialog(null)} /> : null}
      {dialog && typeof dialog === "object" && "add" in dialog ? (
        <AddScentDialog
          set={dialog.add}
          bundles={data!.bundles}
          products={products}
          onDone={done}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog && typeof dialog === "object" && "rename" in dialog ? (
        <NameDialog
          title="Rename set"
          hint="What shoppers see in the menu. Its scents keep their own names and addresses."
          initial={dialog.rename.name}
          action="Save"
          onSave={async (name) => {
            await bundleApi("/sets", "PATCH", { id: dialog.rename.id, name });
            done(`Renamed to ${name}.`);
          }}
          onClose={() => setDialog(null)}
        />
      ) : null}
    </div>
  );
}

function groupLine(g: Group): string {
  const n = (s: BundleStatus) => g.rows.filter((b) => b.status === s).length;
  const parts = STATUS_CHOICES.slice()
    .reverse()
    .filter((s) => n(s))
    .map((s) => `${n(s)} ${BUNDLE_STATUS_LABEL[s].toLowerCase()}`);
  return parts.join(", ") || "No bundles yet";
}

function Row({
  b,
  products,
  ready,
  busy,
  picked,
  onPick,
  onPickClick,
  onChange,
}: {
  b: Bundle;
  products: BundleProductOption[];
  ready: boolean;
  busy: boolean;
  picked: boolean;
  onPick: (on: boolean) => void;
  onPickClick: (e: { shiftKey: boolean }) => void;
  onChange: (patch: { status?: BundleStatus; percent_off?: number | null }) => Promise<boolean>;
}) {
  const saved = b.percent_off == null ? "" : String(b.percent_off);
  const [pct, setPct] = useState<string | null>(null);
  const here = products.filter((p) => p.brand === b.brand);
  const { low, high } = piecesPrice(b.slots, here);
  const off = 1 - (b.percent_off ?? 0) / 100;
  const today = easternToday();
  const chosenPhoto = withDraft(b).images.find((p) => photoShows(p, b.status, today))?.url;
  const piece = b.slots.find((s) => s.kind === "product");
  const photo = chosenPhoto ?? (piece?.kind === "product" ? here.find((p) => p.part === piece.part)?.images[0] : undefined);
  const needs = bundleNeeds(b);
  const own = b.overrides.includes("percent_off");
  const href = `/storefronts/bundles/${b.id}`;

  const commit = async () => {
    const typed = pct;
    setPct(null);
    if (typed == null || typed === saved || typed === "") return;
    await onChange({ percent_off: Number(typed) });
  };

  return (
    <tr className={clsx("border-t border-brand-900/6 align-middle transition-colors hover:bg-white/60", picked && "bg-brand-50/60", busy && "opacity-60")}>
      <td className="px-3 py-2">
        <input type="checkbox" aria-label={`Choose ${b.name}`} title={SHIFT_SELECT_HINT} checked={picked} onClick={onPickClick} onChange={(e) => onPick(e.target.checked)} />
      </td>
      <td className="px-3 py-2">
        <Link href={href} className="flex min-w-0 items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg border border-brand-900/8 bg-brand-900/5 text-ink-subtle">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" loading="lazy" className={clsx("h-full w-full object-cover", !chosenPhoto && "opacity-60")} />
            ) : (
              <ImageOff size={15} />
            )}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium text-ink hover:underline">{(b.set_id && b.scent_label) || b.name}</span>
            <span className="block truncate text-xs text-ink-muted">{b.slots.map((s) => (s.quantity > 1 ? `${s.quantity} × ${s.name}` : s.name)).join(" + ") || "No products yet"}</span>
          </span>
        </Link>
      </td>
      <td className="px-3 py-2">
        <select
          value={b.status}
          disabled={!ready || busy}
          aria-label={`Status of ${b.name}`}
          onChange={(e) => void onChange({ status: e.target.value as BundleStatus })}
          className={clsx("rounded-full border-0 py-1 pl-2.5 pr-7 text-xs font-medium focus:ring-2 focus:ring-brand-200", STATUS_CHIP[b.status])}
        >
          {STATUS_CHOICES.map((s) => (
            <option key={s} value={s}>
              {BUNDLE_STATUS_LABEL[s]}
            </option>
          ))}
        </select>
      </td>
      <td className="px-3 py-2">
        <span className="inline-flex items-center gap-1">
          <input
            inputMode="decimal"
            value={pct ?? saved}
            disabled={!ready || busy}
            aria-label={`Percent off ${b.name}`}
            onChange={(e) => setPct(e.target.value.replace(/[^0-9.]/g, ""))}
            onBlur={() => void commit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") setPct(null);
            }}
            className="w-11 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm tabular-nums text-ink hover:border-brand-900/15 hover:bg-white/60 focus:border-brand-400 focus:bg-white focus:outline-none"
          />
          %
        </span>
        {own ? <span className="block px-2 text-[11px] text-ink-muted" title="Different from the rest of its set">Its own</span> : null}
      </td>
      <td className="px-3 py-2 tabular-nums text-ink">
        {high > 0 ? (
          <>
            {high - low > 0.004 ? `${fmtMoney(low * off)}+` : fmtMoney(low * off)}
            {b.percent_off ? <span className="ml-1.5 text-xs text-ink-subtle line-through">{fmtMoney(low)}</span> : null}
          </>
        ) : (
          "–"
        )}
      </td>
      <td className="truncate px-3 py-2">
        <StockLine bundle={b} products={products} />
      </td>
      <td className="px-3 py-2 text-xs">
        {b.draft ? <span className="block font-medium text-brand-700">Unpublished changes</span> : null}
        {needs.length ? <span className="text-ink-muted">{needs.join(", ").replace(/^./, (c) => c.toUpperCase())}</span> : b.draft ? null : <span className="text-ink-subtle">–</span>}
      </td>
      <td className="px-3 py-2">
        <span className="flex justify-end gap-1">
          {b.status !== "draft" && STORES_WITH_BUNDLES.includes(b.brand) ? (
            <a
              href={`https://${STORE_SITE[b.brand].host}/bundles/${b.slug}`}
              target="_blank"
              rel="noreferrer"
              aria-label={`Open ${b.name} on the store`}
              className="rounded-lg p-1.5 text-ink-muted hover:bg-brand-50/80 hover:text-ink"
            >
              <ExternalLink size={14} />
            </a>
          ) : null}
          <Link href={href} aria-label={`Edit ${b.name}`} className="rounded-lg p-1.5 text-ink-muted hover:bg-brand-50/80 hover:text-ink">
            <Pencil size={14} />
          </Link>
        </span>
      </td>
    </tr>
  );
}

function NameDialog({
  title,
  hint,
  initial = "",
  action,
  onSave,
  onClose,
}: {
  title: string;
  hint: string;
  initial?: string;
  action: string;
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            await onSave(name.trim());
          } catch (err) {
            setError(errorText(err));
            setBusy(false);
          }
        }}
      >
        <div>
          <label className={labelCls} htmlFor="name-field">Name</label>
          <input id="name-field" autoFocus value={name} onChange={(e) => setName(e.target.value)} className={FIELD_CLS} />
          <p className="mt-1.5 text-xs text-ink-muted">{hint}</p>
        </div>
        {error ? <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnLine} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className={btnPrimary} disabled={busy || !name.trim()}>
            {busy ? <Loader2 size={14} className="animate-spin" /> : null} {action}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function SingleDialog({ onMade, onClose }: { onMade: (id: string) => void; onClose: () => void }) {
  return (
    <NameDialog
      title="Single bundle"
      hint="For a bundle that comes one way, like Cyprès Indulgence for Him. It starts as a draft."
      action="Create draft"
      onSave={async (name) => {
        const r = await bundleApi<{ bundle: Bundle }>("", "POST", { name, brand: "NI", is_gift: true });
        onMade(r.bundle.id);
      }}
      onClose={onClose}
    />
  );
}
