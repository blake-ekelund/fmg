"use client";

import { ListSkeleton } from "@/components/Skeletons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { SHIFT_SELECT_HINT, setMany, useShiftSelect } from "@/lib/useShiftSelect";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  Search,
  Mail,
  Phone,
  MapPin,
  Users,
  Plus,
  Loader2,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  AlertTriangle,
  UserPlus,
  Check,
  X,
} from "lucide-react";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import DownloadIcon from "@/components/ui/DownloadIcon";
import { SEED_REPS, authHeader, cityLine, hasMailingAddress, isSeed, loadReps } from "./repShared";
import RepAvatar from "./RepAvatar";
import type { SalesRep } from "./reps";
import RepEmailModal from "./RepEmailModal";
import RepFormModal from "./RepFormModal";
import PageMeta from "@/components/PageMeta";

const PAGE_SIZE = 25;

/* Agency-filter sentinel for reps with no agency on file. Underscored so it
   can't collide with a real agency name coming back from the table. */
const NO_AGENCY = "__none__";

/* ---------------------------
   Sorting
--------------------------- */
type SortKey = "name" | "agency" | "territory" | "location" | "email" | "phone";
type SortDir = "asc" | "desc";

const SORT_VALUE: Record<SortKey, (r: SalesRep) => string> = {
  name: (r) => r.name,
  // Sort by agency name, then code, so one agency's reps stay together.
  agency: (r) => `${r.agency} ${String(r.agencyCode ?? "").padStart(6, "0")}`,
  territory: (r) => r.territory,
  // State first: "who covers the Southwest" is the real question behind this column.
  location: (r) => [r.state, r.city].filter(Boolean).join(" "),
  email: (r) => r.email,
  // Compare digits only, so 612-281-7921 and 612.281.7921 sort together.
  phone: (r) => r.phone.replace(/\D/g, ""),
};

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "name", label: "Rep" },
  { key: "agency", label: "Agency" },
  { key: "territory", label: "Territory" },
  { key: "location", label: "Mailing address" },
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone" },
];

export default function SalesTeamPage() {
  const router = useRouter();

  const [reps, setReps] = useState<SalesRep[]>(SEED_REPS);
  const [readOnly, setReadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  // Each filter holds every choice ticked; none ticked means all.
  const [agency, setAgency] = useState<string[]>([]);
  const [territory, setTerritory] = useState<string[]>([]);
  const [stateSel, setStateSel] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({
    key: "name",
    dir: "asc",
  });
  const [selected, setSelected] = useState<Set<string>>(new Set());

  /** New column starts ascending; the same column flips direction. */
  function toggleSort(key: SortKey) {
    setSort((prev) =>
      prev.key === key
        ? { key, dir: prev.dir === "asc" ? "desc" : "asc" }
        : { key, dir: "asc" },
    );
    setPage(0);
  }

  const [emailOpen, setEmailOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);

  // Portal-invite state, keyed by rep id.
  const [inviteState, setInviteState] = useState<Record<string, "loading" | "done" | "error">>({});
  const [inviteMsg, setInviteMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function invite(rep: SalesRep) {
    if (!rep.id) return;
    setInviteState((s) => ({ ...s, [rep.id as string]: "loading" }));
    setInviteMsg(null);
    try {
      const res = await fetch("/api/portal/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ repId: rep.id }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? `Failed (${res.status})`);
      setInviteState((s) => ({ ...s, [rep.id as string]: "done" }));
      setInviteMsg({ ok: true, text: `${rep.name}: ${json.message ?? "Invite sent."}` });
    } catch (e) {
      setInviteState((s) => ({ ...s, [rep.id as string]: "error" }));
      setInviteMsg({ ok: false, text: `${rep.name}: ${e instanceof Error ? e.message : String(e)}` });
    }
  }

  const load = useCallback(async () => {
    try {
      const { reps, readOnly } = await loadReps();
      setLoadError(null);
      setReadOnly(readOnly);
      setReps(reps);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await load();
      setLoading(false);
    })();
  }, [load]);

  const agencies = useMemo(
    () => Array.from(new Set(reps.map((r) => r.agency).filter(Boolean))).sort(),
    [reps],
  );

  /* Reps with a blank agency are dropped from `agencies` above, so without a
     dedicated option they'd only ever be reachable under "All agencies". */
  const unassigned = useMemo(() => reps.filter((r) => !r.agency).length, [reps]);

  const territories = useMemo(
    () => Array.from(new Set(reps.map((r) => r.territory).filter(Boolean))).sort(),
    [reps],
  );
  const stateList = useMemo(
    () => Array.from(new Set(reps.map((r) => r.state).filter(Boolean))).sort(),
    [reps],
  );

  /* A ticked choice can stop existing: the last unassigned rep gets an agency,
     or an agency's last rep is deleted. Ignore ticks with nothing behind them,
     so the table never strands on a filter nobody can see. */
  const agencyOn = useMemo(
    () => agency.filter((a) => (a === NO_AGENCY ? unassigned > 0 : agencies.includes(a))),
    [agency, agencies, unassigned],
  );
  const territoryOn = useMemo(() => territory.filter((t) => territories.includes(t)), [territory, territories]);
  const stateOn = useMemo(() => stateSel.filter((x) => stateList.includes(x)), [stateSel, stateList]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reps.filter((r) => {
      if (agencyOn.length && !agencyOn.includes(r.agency || NO_AGENCY)) return false;
      if (territoryOn.length && !territoryOn.includes(r.territory)) return false;
      if (stateOn.length && !stateOn.includes(r.state)) return false;
      if (q) {
        const hay = [r.name, r.agency, r.territory, r.address, r.city, r.state, r.zip, r.email]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [reps, query, agencyOn, territoryOn, stateOn]);

  /* Blanks always sink to the bottom, in either direction — a directory sorted
     by Phone should lead with the reps who have one, not with the gaps. */
  const sorted = useMemo(() => {
    const value = SORT_VALUE[sort.key];
    const factor = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = value(a);
      const bv = value(b);
      if (!av && !bv) return a.name.localeCompare(b.name);
      if (!av) return 1;
      if (!bv) return -1;
      const cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: "base" });
      return cmp !== 0 ? cmp * factor : a.name.localeCompare(b.name);
    });
  }, [filtered, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount - 1);
  const pageItems = sorted.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
  const from = filtered.length === 0 ? 0 : safePage * PAGE_SIZE + 1;
  const to = Math.min(filtered.length, (safePage + 1) * PAGE_SIZE);

  // Selectable = every filtered rep with an email (across all pages).
  const selectableIds = useMemo(
    () => filtered.filter((r) => r.email).map((r) => r.id as string),
    [filtered],
  );
  const allSelected =
    selectableIds.length > 0 && selectableIds.every((id) => selected.has(id));

  // Shift + click does the same to every rep on the page between the last box
  // and this one (reps with no email can't be selected, so they are skipped).
  const { noteClick, rangeFor } = useShiftSelect();
  function toggle(id: string) {
    const ids = rangeFor(id, pageItems.filter((r) => r.email).map((r) => r.id as string));
    setSelected((prev) => setMany(prev, ids, !prev.has(id)));
  }

  function toggleAll() {
    setSelected((prev) => {
      const next = new Set(prev);
      if (allSelected) selectableIds.forEach((id) => next.delete(id));
      else selectableIds.forEach((id) => next.add(id));
      return next;
    });
  }

  const selectedReps = useMemo(
    () => reps.filter((r) => r.id && selected.has(r.id)),
    [reps, selected],
  );

  const withoutEmail = filtered.filter((r) => !r.email).length;
  const withoutAddress = filtered.filter((r) => !hasMailingAddress(r)).length;

  /* Mailing list for a mail merge or label sheet: the ticked reps, or every
     rep in the current search and agency filter when none are ticked. Reps
     with no address still get a row, so the gaps are easy to see and fill. */
  const [listBusy, setListBusy] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const mailingReps = selectedReps.length > 0 ? selectedReps : sorted;

  async function downloadMailingList() {
    setListBusy(true);
    setListError(null);
    try {
      const XLSX = await import("xlsx");
      const rows = mailingReps.map((r) => ({
        Name: r.name,
        Agency: r.agency,
        "Street address": r.address,
        City: r.city,
        State: r.state,
        Zip: r.zip,
        Territory: r.territory,
        Email: r.email,
        Phone: r.phone,
      }));
      const sheet = XLSX.utils.json_to_sheet(rows);
      sheet["!cols"] = [22, 26, 32, 18, 7, 9, 24, 30, 16].map((wch) => ({ wch }));
      // Zip codes are text, so a leading zero (01886) survives.
      rows.forEach((r, i) => {
        const cell = sheet[XLSX.utils.encode_cell({ r: i + 1, c: 5 })];
        if (cell) {
          cell.t = "s";
          cell.v = String(r.Zip ?? "");
        }
      });
      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "Rep mailing list");
      XLSX.writeFile(book, `rep-mailing-list-${new Date().toISOString().slice(0, 10)}.xlsx`);
    } catch {
      setListError("The mailing list couldn't be made. Please try again; if it keeps failing, tell Blake.");
    } finally {
      setListBusy(false);
    }
  }
  const isFiltered = query.trim() !== "" || agencyOn.length + territoryOn.length + stateOn.length > 0;

  function clearFilters() {
    setQuery("");
    setAgency([]);
    setTerritory([]);
    setStateSel([]);
    setPage(0);
  }

  return (
    <div className="w-full space-y-4 p-5 md:px-7">
      <PageMeta
        title="Rep Directory"
        description="Every sales rep and agency — search, edit, email, and send portal invites."
      />
      {loadError && (
        <Banner tone="critical" icon={AlertTriangle}>
          {loadError}
        </Banner>
      )}

      {readOnly && !loading && (
        <Banner tone="warning" icon={AlertTriangle}>
          Showing the built-in roster (read-only). Run the{" "}
          <code className="rounded bg-warning-soft px-1 font-mono">sales_reps</code>{" "}
          migration (<code className="rounded bg-warning-soft px-1 font-mono">supabase db push</code>)
          to enable editing, adding reps and portal invites.
        </Banner>
      )}

      {inviteMsg && (
        <Banner
          tone={inviteMsg.ok ? "positive" : "critical"}
          icon={inviteMsg.ok ? Check : AlertTriangle}
          onDismiss={() => setInviteMsg(null)}
        >
          {inviteMsg.text}
        </Banner>
      )}

      {/* ─── Toolbar: every control is the same glass and height ─── */}
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Mobile: search fills the row and the Email button sits beside it. */}
        <div className="relative min-w-0 flex-1 sm:w-72 sm:flex-none">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
            placeholder="Search name, agency, territory, address"
            aria-label="Search reps"
            className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle max-md:text-base"
          />
        </div>

        {/* Filters are desktop-only: on a phone, search already covers them. */}
        <div className="hidden items-center gap-2.5 sm:flex">
          <MultiSelectFilter
            selected={agencyOn}
            onChange={(v) => {
              setAgency(v);
              setPage(0);
            }}
            options={[
              ...agencies.map((a) => ({ value: a, label: a })),
              // Only worth a row when there is something behind it.
              ...(unassigned > 0 ? [{ value: NO_AGENCY, label: `No agency (${unassigned})` }] : []),
            ]}
            placeholder="All agencies"
            searchPlaceholder="Type an agency…"
            noun="agencies"
          />
          <MultiSelectFilter
            selected={territoryOn}
            onChange={(v) => {
              setTerritory(v);
              setPage(0);
            }}
            options={territories.map((t) => ({ value: t, label: t }))}
            placeholder="All territories"
            searchPlaceholder="Type a territory…"
            noun="territories"
          />
          <MultiSelectFilter
            selected={stateOn}
            onChange={(v) => {
              setStateSel(v);
              setPage(0);
            }}
            options={stateList.map((x) => ({ value: x, label: x }))}
            placeholder="All states"
            searchPlaceholder="Type a state…"
            noun="states"
          />
          {isFiltered && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted transition hover:text-ink"
            >
              <X size={12} /> Clear filters
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2.5 sm:ml-auto">
          {!readOnly && (
            <button type="button" onClick={() => setFormOpen(true)} className="glass-btn !hidden sm:!inline-flex">
              <Plus size={15} className="icon-turn" />
              Add rep
            </button>
          )}
          <button
            type="button"
            onClick={downloadMailingList}
            disabled={listBusy || mailingReps.length === 0}
            title={
              selected.size > 0
                ? `Download the mailing addresses of the ${selected.size} ticked rep${selected.size === 1 ? "" : "s"} as an Excel file`
                : "Download the mailing addresses of every rep shown as an Excel file"
            }
            className="glass-btn !hidden sm:!inline-flex"
          >
            {listBusy ? <Loader2 size={15} className="animate-spin" /> : <DownloadIcon size={15} />}
            Mailing list
          </button>
          <button
            type="button"
            onClick={() => setEmailOpen(true)}
            disabled={selected.size === 0}
            className="glass-btn glass-btn-primary shrink-0"
          >
            <Mail size={15} />
            <span>Email{selected.size > 0 ? ` ${selected.size}` : ""}</span>
            {/* The "rep(s)" tail is desktop-only so the mobile button stays compact. */}
            <span className="hidden sm:inline">rep{selected.size === 1 ? "" : "s"}</span>
          </button>
        </div>
      </div>

      {/* ─── Table ─── */}
      {loading ? (
        <ListSkeleton card rows={8} />
      ) : (
        /* Panel chrome is desktop-only; on mobile each rep is a standalone card. */
        <div className="glass-card overflow-hidden max-md:contents">
          {/* Desktop: full table. Below md it becomes a card list — an 860px
              table in a horizontal scroller is unusable on a phone. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[860px] text-[11px]">
              <thead>
                <tr className="glass-table-head text-left text-[10px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
                  <th className="w-9 px-3 py-2">
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Select all reps"
                      className="h-3 w-3 cursor-pointer rounded border-line-strong accent-brand-700"
                    />
                  </th>
                  {COLUMNS.map((col) => (
                    <SortableTh
                      key={col.key}
                      label={col.label}
                      active={sort.key === col.key}
                      dir={sort.dir}
                      onClick={() => toggleSort(col.key)}
                    />
                  ))}
                  <th className="w-20 px-3 py-2 text-right">Portal</th>
                </tr>
              </thead>
              <tbody className="glass-rows">
                {pageItems.map((r) => {
                  const id = r.id as string;
                  const isSel = selected.has(id);
                  const canSelect = !!r.email;
                  return (
                    <tr
                      key={id}
                      onClick={() => router.push(`/sales-team/${id}`)}
                      className={
                        "group cursor-pointer transition-colors " +
                        (isSel ? "bg-brand-50/70" : "hover:bg-white/70")
                      }
                    >
                      {/* Selection is checkbox-only now that the row itself
                          drills into the rep. */}
                      <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={isSel}
                          disabled={!canSelect}
                          onClick={noteClick}
                          onChange={() => toggle(id)}
                          aria-label={`Select ${r.name}`}
                          title={canSelect ? SHIFT_SELECT_HINT : "No email on file"}
                          className="h-3 w-3 cursor-pointer rounded border-line-strong accent-brand-700 disabled:cursor-not-allowed disabled:opacity-30"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          <RepAvatar rep={r} size={22} />
                          <span className="font-medium text-ink group-hover:text-brand-700">
                            {r.name}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2 text-ink-secondary">
                        {r.agency}
                        {!!r.agencyCode && (
                          <span className="ml-1 text-[10px] text-ink-subtle">
                            {r.agencyCode}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-ink-secondary">
                        {r.territory || <Dash />}
                      </td>
                      <td className="px-3 py-2 text-ink-muted">
                        {r.address || cityLine(r) ? (
                          <span className="inline-flex items-start gap-1">
                            <MapPin size={11} className="mt-1 shrink-0 text-ink-subtle" />
                            <span className="leading-snug">
                              {r.address && <span className="block whitespace-nowrap text-ink-secondary">{r.address}</span>}
                              {cityLine(r) && <span className="block whitespace-nowrap">{cityLine(r)}</span>}
                              {!hasMailingAddress(r) && (
                                <span className="block text-amber-700">Address not complete</span>
                              )}
                            </span>
                          </span>
                        ) : (
                          <span className="text-ink-subtle">No address yet</span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {r.email ? (
                          <span className="inline-flex items-center gap-1 text-ink-secondary">
                            <Mail size={11} className="shrink-0 text-ink-subtle" />
                            {r.email}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-ink-subtle">
                            <Mail size={11} className="shrink-0" />
                            No email on file
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {r.phone ? (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-ink-secondary">
                            <Phone size={10} className="shrink-0 text-ink-subtle" />
                            {r.phone}
                          </span>
                        ) : (
                          <Dash />
                        )}
                      </td>
                      <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1">
                          {r.portal === "member" ? (
                            <span
                              className="inline-flex items-center gap-1 rounded-full bg-positive-soft px-2 py-0.5 text-[10px] font-medium text-positive"
                              title={`${r.name} has a portal login`}
                            >
                              <Check size={11} /> Member
                            </span>
                          ) : r.portal === "staff" ? (
                            <span
                              className="inline-flex items-center rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-medium text-ink-secondary"
                              title={`${r.name} signs in as FMG staff, so no rep invitation is needed`}
                            >
                              Staff
                            </span>
                          ) : !isSeed(r) && r.email ? (
                            <button
                              type="button"
                              onClick={() => invite(r)}
                              disabled={inviteState[id] === "loading"}
                              className={
                                "inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-medium transition " +
                                (inviteState[id] === "done"
                                  ? "text-positive"
                                  : r.portal === "invited"
                                    ? "text-warning hover:bg-white"
                                    : "text-ink-muted hover:bg-white hover:text-ink")
                              }
                              title={
                                r.portal === "invited"
                                  ? `${r.name} was invited but hasn't opened it yet. Click to send it again.`
                                  : `Invite ${r.name} to the rep portal`
                              }
                            >
                              {inviteState[id] === "loading" ? (
                                <Loader2 size={11} className="animate-spin" />
                              ) : inviteState[id] === "done" ? (
                                <>
                                  <Check size={11} /> Sent
                                </>
                              ) : r.portal === "invited" ? (
                                <>
                                  <Mail size={11} /> Invited
                                </>
                              ) : (
                                <>
                                  <UserPlus size={11} /> Invite
                                </>
                              )}
                            </button>
                          ) : (
                            <ChevronRight
                              size={13}
                              className="text-ink-subtle opacity-0 transition group-hover:opacity-100"
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr>
                    <td colSpan={8} className="px-3 py-14 text-center">
                      <Users size={20} className="mx-auto mb-2 text-ink-subtle" />
                      <p className="text-[11px] font-medium text-ink-secondary">
                        No reps match your search.
                      </p>
                      {isFiltered && (
                        <button
                          type="button"
                          onClick={clearFilters}
                          className="mt-2 text-[11px] font-medium text-brand-700 hover:underline"
                        >
                          Clear filters
                        </button>
                      )}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Mobile: one tappable card per rep */}
          <ul className="space-y-2 md:hidden">
            {pageItems.map((r) => {
              const id = r.id as string;
              const isSel = selected.has(id);
              const canSelect = !!r.email;
              return (
                <li
                  key={id}
                  className={
                    "glass-card transition-colors " + (isSel ? "ring-2 ring-brand-400/60" : "")
                  }
                >
                  <div className="flex items-start gap-2.5 px-3 py-3">
                    <label
                      className="flex min-h-11 min-w-6 items-start pt-0.5"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        checked={isSel}
                        disabled={!canSelect}
                        onClick={noteClick}
                        onChange={() => toggle(id)}
                        aria-label={`Select ${r.name}`}
                        className="h-4 w-4 cursor-pointer rounded border-line-strong accent-brand-700 disabled:cursor-not-allowed disabled:opacity-30"
                      />
                    </label>

                    <Link href={`/sales-team/${id}`} className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <RepAvatar rep={r} size={26} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-ink">
                            {r.name}
                          </div>
                          <div className="truncate text-[11px] text-ink-muted">
                            {[r.agency, r.territory].filter(Boolean).join(" · ") || "—"}
                          </div>
                        </div>
                        <ChevronRight size={14} className="shrink-0 text-ink-subtle" />
                      </div>

                      <div className="mt-1.5 space-y-1 pl-[34px] text-[11px]">
                        <div className="flex items-center gap-1.5 text-ink-secondary">
                          <Mail size={11} className="shrink-0 text-ink-subtle" />
                          {r.email ? (
                            <span className="truncate">{r.email}</span>
                          ) : (
                            <span className="text-ink-subtle">No email on file</span>
                          )}
                        </div>
                        {r.phone && (
                          <div className="flex items-center gap-1.5 text-ink-secondary">
                            <Phone size={11} className="shrink-0 text-ink-subtle" />
                            {r.phone}
                          </div>
                        )}
                        {(r.address || cityLine(r)) && (
                          <div className="flex items-start gap-1 text-ink-muted">
                            <MapPin size={11} className="mt-1 shrink-0 text-ink-subtle" />
                            <span className="leading-snug">
                              {r.address && <span className="block">{r.address}</span>}
                              {cityLine(r) && <span className="block">{cityLine(r)}</span>}
                            </span>
                          </div>
                        )}
                      </div>
                    </Link>
                  </div>
                </li>
              );
            })}
            {filtered.length === 0 && (
              <li className="glass-card px-3 py-12 text-center">
                <Users size={20} className="mx-auto mb-2 text-ink-subtle" />
                <p className="text-[11px] font-medium text-ink-secondary">
                  No reps match your search.
                </p>
                {isFiltered && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="mt-2 text-[11px] font-medium text-brand-700 hover:underline"
                  >
                    Clear filters
                  </button>
                )}
              </li>
            )}
          </ul>

          {/* Pagination */}
          {filtered.length > 0 && (
            <div className="glass-table-foot mt-2 flex items-center justify-between px-3 py-2 text-[11px] text-ink-muted max-md:rounded-xl md:mt-0 md:px-4 md:py-2.5">
              <span>
                Showing {from}–{to} of {filtered.length} rep{filtered.length === 1 ? "" : "s"}
                {selected.size > 0 && <span className="font-medium text-brand-700"> · {selected.size} selected</span>}
                <span className="hidden text-ink-subtle sm:inline">
                  {" "}
                  · {reps.length} reps, {agencies.length} agencies, {stateList.length} states in all
                </span>
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.max(0, p - 1))}
                  disabled={safePage === 0}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-white/90 bg-white/70 px-2 py-1 font-medium text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40"
                >
                  <ChevronLeft size={11} /> Prev
                </button>
                <span className="px-2">
                  Page {safePage + 1} of {pageCount}
                </span>
                <button
                  type="button"
                  onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
                  disabled={safePage >= pageCount - 1}
                  className="inline-flex items-center gap-0.5 rounded-lg border border-white/90 bg-white/70 px-2 py-1 font-medium text-ink-secondary shadow-sm transition hover:bg-white disabled:opacity-40"
                >
                  Next <ChevronRight size={11} />
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {withoutEmail > 0 && (
        <p className="text-[10px] text-ink-subtle">
          {withoutEmail} rep{withoutEmail === 1 ? "" : "s"} in this view{" "}
          {withoutEmail === 1 ? "has" : "have"} no email on file and can&apos;t be
          selected for a send.
        </p>
      )}

      {withoutAddress > 0 && (
        <p className="text-[10px] text-ink-subtle">
          {withoutAddress} rep{withoutAddress === 1 ? "" : "s"} in this view{" "}
          {withoutAddress === 1 ? "is" : "are"} missing a full mailing address. Open the rep and type it in; it saves by itself.
        </p>
      )}
      {listError && <p className="text-xs text-red-700">{listError}</p>}

      <RepEmailModal open={emailOpen} onClose={() => setEmailOpen(false)} reps={selectedReps} />
      {/* Editing happens on the rep's own page; this is create-only. */}
      <RepFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        rep={null}
        onSaved={load}
      />
    </div>
  );
}

/* ─── Small building blocks ─── */

function Dash() {
  return <span className="text-ink-subtle">—</span>;
}

function SortableTh({
  label,
  active,
  dir,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  onClick: () => void;
}) {
  return (
    <th
      className="px-3 py-2"
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={onClick}
        title={`Sort by ${label}`}
        className={
          "group inline-flex items-center gap-1 uppercase tracking-[0.1em] transition-colors " +
          (active ? "text-brand-700" : "hover:text-ink-secondary")
        }
      >
        {label}
        {active ? (
          dir === "asc" ? (
            <ChevronUp size={11} className="shrink-0" />
          ) : (
            <ChevronDown size={11} className="shrink-0" />
          )
        ) : (
          <ChevronsUpDown
            size={11}
            className="shrink-0 opacity-0 transition-opacity group-hover:opacity-60"
          />
        )}
      </button>
    </th>
  );
}

function Banner({
  tone,
  icon: Icon,
  children,
  onDismiss,
}: {
  tone: "critical" | "warning" | "positive";
  icon: typeof AlertTriangle;
  children: React.ReactNode;
  onDismiss?: () => void;
}) {
  const tones = {
    critical: "border-critical/20 bg-critical-soft text-critical",
    warning: "border-warning/20 bg-warning-soft text-warning",
    positive: "border-positive/20 bg-positive-soft text-positive",
  } as const;

  return (
    <div className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-[11px] ${tones[tone]}`}>
      <Icon size={13} className="mt-px shrink-0" />
      <span className="min-w-0 flex-1">{children}</span>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss"
          className="shrink-0 opacity-60 transition hover:opacity-100"
        >
          <X size={12} />
        </button>
      )}
    </div>
  );
}
