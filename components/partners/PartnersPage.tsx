"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  Check,
  Clock,
  Loader2,
  RotateCcw,
  Search,
  ShoppingBag,
  X,
} from "lucide-react";
import clsx from "clsx";
import PageMeta from "@/components/PageMeta";
import ApproveAccountDialog from "@/components/partners/ApproveAccountDialog";
import {
  ErrorBar,
  Segmented,
  SearchBox,
  SkeletonRows,
  TableHead,
  TableMessage,
  listPageCls,
  selectCls,
} from "@/components/listPage";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { PartnerProfile, PartnerStatus } from "@/lib/wholesalePortal";
import { channelFlag } from "@/lib/fishbowlCustomer";

async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const STATUS_META: Record<
  PartnerStatus,
  { label: string; chip: string; Icon: typeof Clock }
> = {
  pending: {
    label: "Pending",
    chip: "bg-amber-50 text-amber-700 border-amber-200",
    Icon: Clock,
  },
  approved: {
    label: "Approved",
    chip: "bg-green-50 text-green-700 border-green-200",
    Icon: BadgeCheck,
  },
  denied: {
    label: "Denied",
    chip: "bg-red-50 text-red-700 border-red-200",
    Icon: X,
  },
};

type PartnerPatch = {
  status?: PartnerStatus;
  sales_rep?: string | null;
  rep_group?: string | null;
  account_number?: string | null;
  /** NET 30 terms: approve / decline a request, or null = back to credit card. */
  net30_status?: "approved" | "denied" | null;
};

type TypeFilter = "all" | "wholesale" | "retail";
type StatusFilter = "all" | PartnerStatus;

const COLS = [
  { label: "Account" },
  { label: "Type" },
  { label: "Store" },
  { label: "Contact" },
  { label: "Rep & group" },
  { label: "Account #" },
  { label: "Joined" },
  { label: "Status" },
  { label: "Actions", className: "text-right" },
];
type RepFilter = "all" | "unassigned" | string;

const isWholesale = (p: PartnerProfile) => p.role === "wholesale";
const isRetail = (p: PartnerProfile) => p.role === "retail";

// D2C accounts all route to the NI house rep and a single Fishbowl D2C
// customer, so these fields carry fixed defaults for retail accounts. The
// defaults are shown (and are searchable / filterable) but only persisted if a
// staff member edits the field — an explicit stored value always wins.
const D2C_DEFAULT_REP = "admin";
const D2C_DEFAULT_REP_GROUP = "NI House";
const D2C_DEFAULT_ACCOUNT_NUMBER = ""; // TODO: set the D2C Fishbowl account number

const effectiveRep = (p: PartnerProfile) =>
  p.sales_rep?.trim() || (isRetail(p) ? D2C_DEFAULT_REP : "");
const effectiveRepGroup = (p: PartnerProfile) =>
  p.rep_group?.trim() || (isRetail(p) ? D2C_DEFAULT_REP_GROUP : "");
const effectiveAccountNumber = (p: PartnerProfile) =>
  p.account_number?.trim() || (isRetail(p) ? D2C_DEFAULT_ACCOUNT_NUMBER : "");

export default function PartnersPage() {
  const [partners, setPartners] = useState<PartnerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** The new wholesale shop being approved (creates its Fishbowl customer). */
  const [approving, setApproving] = useState<PartnerProfile | null>(null);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [repFilter, setRepFilter] = useState<RepFilter>("all");
  const [storeFilter, setStoreFilter] = useState<"all" | "sassy" | "ni">("all");

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/partners", { headers: await authHeader() });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      setError(null);
      setPartners(json.partners as PartnerProfile[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await reload();
      setLoading(false);
    })();
  }, [reload]);

  async function patchPartner(id: string, patch: PartnerPatch) {
    setBusyId(id);
    try {
      const res = await fetch("/api/partners", {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          ...(await authHeader()),
        },
        body: JSON.stringify({ id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      setError(null);
      setPartners((prev) =>
        prev.map((p) => (p.id === id ? (json.partner as PartnerProfile) : p))
      );
    } finally {
      setBusyId(null);
    }
  }

  /* Autocomplete suggestions for the manual rep / rep-group fields: every
     distinct value in play (stored values plus the D2C defaults), so staff can
     reuse prior entries. */
  const repOptions = useMemo(() => {
    const set = new Set<string>([D2C_DEFAULT_REP]);
    for (const p of partners) {
      const r = effectiveRep(p);
      if (r) set.add(r);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [partners]);
  const repGroupOptions = useMemo(() => {
    const set = new Set<string>([D2C_DEFAULT_REP_GROUP]);
    for (const p of partners) {
      const r = effectiveRepGroup(p);
      if (r) set.add(r);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [partners]);

  const typeCounts = useMemo(() => {
    let wholesale = 0;
    let retail = 0;
    for (const p of partners) {
      if (isWholesale(p)) wholesale++;
      else if (isRetail(p)) retail++;
    }
    return { all: partners.length, wholesale, retail };
  }, [partners]);

  const statusCounts = useMemo(() => {
    const c = { all: 0, pending: 0, approved: 0, denied: 0 };
    for (const p of partners) {
      if (!isWholesale(p)) continue;
      c.all++;
      c[p.wholesale_status]++;
    }
    return c;
  }, [partners]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return partners
      .filter((p) => {
        if (typeFilter === "wholesale" && !isWholesale(p)) return false;
        if (typeFilter === "retail" && !isRetail(p)) return false;
        // Wholesale status is only meaningful for wholesale accounts — a status
        // filter therefore implicitly narrows to wholesale.
        if (statusFilter !== "all") {
          if (!isWholesale(p)) return false;
          if (p.wholesale_status !== statusFilter) return false;
        }
        if (storeFilter !== "all" && p.signup_store !== storeFilter)
          return false;
        if (repFilter === "unassigned" && effectiveRep(p)) return false;
        if (
          repFilter !== "all" &&
          repFilter !== "unassigned" &&
          effectiveRep(p).toLowerCase() !== repFilter.toLowerCase()
        )
          return false;
        if (q) {
          const hay = [
            p.business_name,
            p.contact_name,
            p.email,
            p.phone,
            p.website,
            p.business_type,
            effectiveRep(p),
            effectiveRepGroup(p),
            effectiveAccountNumber(p),
            p.signup_store,
          ]
            .filter(Boolean)
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        // Pending wholesale applications float to the top (the review queue),
        // then newest first across everything else.
        const aPending = isWholesale(a) && a.wholesale_status === "pending";
        const bPending = isWholesale(b) && b.wholesale_status === "pending";
        if (aPending !== bPending) return aPending ? -1 : 1;
        return (b.created_at ?? "").localeCompare(a.created_at ?? "");
      });
  }, [partners, query, typeFilter, statusFilter, repFilter, storeFilter]);

  const typePills: { value: TypeFilter; label: string; count: number }[] = [
    { value: "all", label: "All", count: typeCounts.all },
    { value: "wholesale", label: "Wholesale", count: typeCounts.wholesale },
    { value: "retail", label: "D2C", count: typeCounts.retail },
  ];

  const statusPills: { value: StatusFilter; label: string; count: number }[] = [
    { value: "all", label: "All", count: statusCounts.all },
    { value: "pending", label: "Pending", count: statusCounts.pending },
    { value: "approved", label: "Approved", count: statusCounts.approved },
    { value: "denied", label: "Denied", count: statusCounts.denied },
  ];

  const showStatusPills = typeFilter !== "retail";

  return (
    <div className={listPageCls}>
      <PageMeta
        title="Accounts"
        description="Every Sassy and NI storefront account — assign reps, approve wholesale."
      />

      {error ? <ErrorBar message={error} onDismiss={() => setError(null)} /> : null}

      {/* One toolbar row, like Products. Type leads as the view switch; the
          Wholesale badge counts approvals waiting. */}
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label="Account type"
          value={typeFilter}
          onChange={setTypeFilter}
          options={typePills.map((t) => ({
            key: t.value,
            label: t.label,
            count: t.value === "wholesale" ? statusCounts.pending : undefined,
          }))}
        />
        <SearchBox value={query} onChange={setQuery} placeholder="Search business, contact, email, account #…" />
        {showStatusPills ? (
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className={selectCls}
            aria-label="Wholesale approval status"
            title="Wholesale approval status"
          >
            {statusPills.map((st) => (
              <option key={st.value} value={st.value}>
                {st.value === "all" ? "All statuses" : st.label} ({st.count})
              </option>
            ))}
          </select>
        ) : null}
        <select
          value={storeFilter}
          onChange={(e) => setStoreFilter(e.target.value as "all" | "sassy" | "ni")}
          className={selectCls}
          aria-label="Signup store"
          title="Filter by signup store"
        >
          <option value="all">All stores</option>
          <option value="sassy">Sassy</option>
          <option value="ni">NI</option>
        </select>
        <select
          value={repFilter}
          onChange={(e) => setRepFilter(e.target.value)}
          className={selectCls}
          aria-label="Sales rep"
          title="Filter by sales rep"
        >
          <option value="all">All reps</option>
          <option value="unassigned">Unassigned</option>
          {repOptions.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      {/* Datalists shared by every row's rep / rep-group inputs. */}
      <datalist id="partner-rep-options">
        {repOptions.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>
      <datalist id="partner-rep-group-options">
        {repGroupOptions.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full text-xs">
          <TableHead cols={COLS} />
          {loading ? (
            <SkeletonRows cols={COLS.length} />
          ) : partners.length === 0 ? (
            <TableMessage cols={COLS.length} icon={<ShoppingBag size={18} />} title="No storefront accounts yet">
              New signups on either store show up here automatically.
            </TableMessage>
          ) : filtered.length === 0 ? (
            <TableMessage cols={COLS.length} icon={<Search size={18} />} title="No accounts match">
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setTypeFilter("all");
                  setStatusFilter("all");
                  setStoreFilter("all");
                  setRepFilter("all");
                }}
                className="text-sm font-medium text-gray-900 underline-offset-2 hover:underline"
              >
                Clear filters
              </button>
            </TableMessage>
          ) : (
            <tbody>
              {filtered.map((p, idx) => (
                <PartnerRow
                  key={p.id}
                  partner={p}
                  last={idx === filtered.length - 1}
                  busy={busyId === p.id}
                  onPatch={patchPartner}
                  onApprove={setApproving}
                />
              ))}
            </tbody>
          )}
        </table>
      </div>

      {!loading && partners.length > 0 ? (
        <div className="text-xs text-gray-400">
          Showing {filtered.length} of {partners.length} accounts
          {statusCounts.pending ? ` · ${statusCounts.pending} wholesale approval${statusCounts.pending === 1 ? "" : "s"} waiting` : ""}
        </div>
      ) : null}

      {approving ? (
        <ApproveAccountDialog
          partner={approving}
          onClose={() => setApproving(null)}
          onDone={() => void reload()}
        />
      ) : null}
    </div>
  );
}

/**
 * A text input that commits (patches) on blur or Enter, not per keystroke.
 * Reset to the latest server value via a `key` on the committed value at the
 * call site (React's recommended pattern), so no state-syncing effect is needed.
 */
function EditableText({
  value,
  placeholder,
  listId,
  disabled,
  onCommit,
}: {
  value: string | null | undefined;
  placeholder: string;
  listId?: string;
  disabled?: boolean;
  onCommit: (next: string | null) => void;
}) {
  const initial = value ?? "";
  const [draft, setDraft] = useState(initial);

  const commit = () => {
    const next = draft.trim();
    if (next !== initial.trim()) onCommit(next || null);
  };

  return (
    <input
      value={draft}
      list={listId}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setDraft(initial);
      }}
      className={clsx(
        "w-full max-w-[150px] rounded-lg border bg-white px-2 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-gray-300",
        draft.trim()
          ? "border-gray-200 font-medium text-gray-900"
          : "border-dashed border-gray-300 text-gray-500"
      )}
    />
  );
}

/**
 * New wholesale shops are created in Fishbowl as GIFT by default. When the
 * shop said it's another kind of business (or didn't say), this flags it so
 * the channel gets set by hand in Fishbowl. Shown until the shop is one that
 * was already a Fishbowl customer (a returning shop keeps its own channel).
 */
function ChannelFlag({ partner: p }: { partner: PartnerProfile }) {
  if (p.customer_kind === "returning") return null;
  const c = channelFlag(p.business_type);
  if (!c.flagged) return null;
  return (
    <div
      className="mt-1 inline-flex rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700"
      title={`New shops are created in Fishbowl as ${c.bookedAs}. ${
        c.said
          ? `This one said it's "${p.business_type}", which belongs in ${c.said}. Change the customer's channel in Fishbowl.`
          : "This one didn't say what kind of business it is. Check, and set the channel in Fishbowl if it isn't a gift shop."
      }`}
    >
      {c.said ? `Booked as ${c.bookedAs} · says ${c.said}` : `Booked as ${c.bookedAs} · type not given`}
    </div>
  );
}

/**
 * How the shop pays. Credit card is the default (charged when an order ships);
 * a shop can ask for NET 30 after three orders, and it's decided here. Until
 * approved, every order it places stays credit card.
 */
function Net30Terms({
  partner: p,
  busy,
  onPatch,
}: {
  partner: PartnerProfile;
  busy: boolean;
  onPatch: (id: string, patch: PartnerPatch) => void;
}) {
  const link = "font-semibold underline-offset-2 hover:underline disabled:opacity-50";
  if (p.net30_status === "requested") {
    return (
      <div className="mt-1 inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] font-medium text-sky-800">
        Asked for NET 30
        <button type="button" disabled={busy} onClick={() => onPatch(p.id, { net30_status: "approved" })} className={clsx(link, "text-green-700")}>
          Approve
        </button>
        <button type="button" disabled={busy} onClick={() => onPatch(p.id, { net30_status: "denied" })} className={clsx(link, "text-red-600")}>
          Decline
        </button>
      </div>
    );
  }
  if (p.net30_status === "approved") {
    return (
      <div className="mt-1 inline-flex items-center gap-x-2 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-700">
        NET 30
        <button type="button" disabled={busy} onClick={() => onPatch(p.id, { net30_status: null })} className={clsx(link, "text-gray-500")} title="New orders go back to credit card">
          Back to card
        </button>
      </div>
    );
  }
  return (
    <div className="mt-1 flex items-center gap-x-2 text-[11px] text-gray-400">
      {p.net30_status === "denied" ? "Credit card · NET 30 declined" : "Credit card"}
      <button type="button" disabled={busy} onClick={() => onPatch(p.id, { net30_status: "approved" })} className={clsx(link, "font-medium text-gray-500")} title="Invoice this shop's new orders NET 30">
        Give NET 30
      </button>
    </div>
  );
}

function PartnerRow({
  partner: p,
  last,
  busy,
  onPatch,
  onApprove,
}: {
  partner: PartnerProfile;
  last: boolean;
  busy: boolean;
  onPatch: (id: string, patch: PartnerPatch) => void;
  onApprove: (p: PartnerProfile) => void;
}) {
  const wholesale = isWholesale(p);
  /** Approving a wholesale shop that isn't linked to Fishbowl creates (or
   *  links) its customer first — the dialog, not a bare status flip. */
  const approve = () =>
    wholesale && !p.fishbowl_customer ? onApprove(p) : onPatch(p.id, { status: "approved" });
  const meta = STATUS_META[p.wholesale_status];
  const joined = p.created_at
    ? new Date(p.created_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";
  const details = [p.business_type, p.expected_monthly_volume]
    .filter(Boolean)
    .join(" · ");

  return (
    <tr
      className={clsx(
        "align-top transition-colors hover:bg-gray-50",
        !last && "border-b border-gray-50",
        busy && "opacity-60"
      )}
    >
      {/* Account: business + (for wholesale) vetting details */}
      <td className="px-3 py-2.5">
        <div className="font-semibold text-gray-900">{p.business_name}</div>
        {wholesale && p.fishbowl_customer ? (
          <div className="mt-0.5 text-[11px] text-emerald-700" title={p.customer_kind === "returning" ? "Returning customer" : "Created in Fishbowl"}>
            → {p.fishbowl_customer}
          </div>
        ) : wholesale && p.claimed_fishbowl_customer ? (
          <div
            className="mt-0.5 inline-flex rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700"
            title="They said this is their shop. Approve to check and link it."
          >
            Says they&apos;re {p.claimed_fishbowl_customer}
          </div>
        ) : wholesale && p.customer_kind === "new" ? (
          <div className="mt-0.5 inline-flex rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">
            New shop · not in Fishbowl yet
          </div>
        ) : null}
        {wholesale ? <ChannelFlag partner={p} /> : null}
        {wholesale ? <Net30Terms partner={p} busy={busy} onPatch={onPatch} /> : null}
        {p.website ? (
          <div className="mt-0.5 max-w-[180px] truncate text-gray-400">
            {p.website}
          </div>
        ) : null}
        {wholesale && (details || p.tax_id) ? (
          <div className="mt-1 max-w-[200px] text-[11px] leading-tight text-gray-400">
            {details ? <div>{details}</div> : null}
            <div>{p.tax_id ? `Tax ID ${p.tax_id}` : "No tax ID yet"}</div>
          </div>
        ) : null}
      </td>

      {/* Type */}
      <td className="px-3 py-2.5">
        {wholesale ? (
          <span className="inline-flex rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-medium text-violet-700">
            Wholesale
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
            <ShoppingBag size={10} /> D2C
          </span>
        )}
      </td>

      {/* Store */}
      <td className="px-3 py-2.5">
        {p.signup_store === "sassy" ? (
          <span className="inline-flex rounded-full bg-pink-50 px-2 py-0.5 text-[11px] font-medium text-pink-700">
            Sassy
          </span>
        ) : p.signup_store === "ni" ? (
          <span className="inline-flex rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
            NI
          </span>
        ) : (
          <span className="text-gray-300">—</span>
        )}
      </td>

      {/* Contact */}
      <td className="px-3 py-2.5">
        <div className="text-gray-900">{p.contact_name}</div>
        <a
          href={`mailto:${p.email}`}
          className="mt-0.5 block max-w-[200px] truncate text-gray-500 hover:text-gray-900 hover:underline"
        >
          {p.email}
        </a>
        {p.phone ? <div className="mt-0.5 text-gray-400">{p.phone}</div> : null}
      </td>

      {/* Rep & group — manual free-text, autocompleted from prior entries */}
      <td className="px-3 py-2.5">
        <div className="space-y-1">
          <EditableText
            key={`rep-${effectiveRep(p)}`}
            value={effectiveRep(p)}
            placeholder="Rep"
            listId="partner-rep-options"
            disabled={busy}
            onCommit={(next) => onPatch(p.id, { sales_rep: next })}
          />
          <EditableText
            key={`group-${effectiveRepGroup(p)}`}
            value={effectiveRepGroup(p)}
            placeholder="Rep group"
            listId="partner-rep-group-options"
            disabled={busy}
            onCommit={(next) => onPatch(p.id, { rep_group: next })}
          />
        </div>
      </td>

      {/* Account # — Fishbowl customer number; D2C defaults to the house account */}
      <td className="px-3 py-2.5">
        <EditableText
          key={`acct-${effectiveAccountNumber(p)}`}
          value={effectiveAccountNumber(p)}
          placeholder={wholesale ? "Fishbowl #" : "Account #"}
          disabled={busy}
          onCommit={(next) => onPatch(p.id, { account_number: next })}
        />
      </td>

      {/* Joined */}
      <td className="whitespace-nowrap px-3 py-2.5 text-gray-500 tabular-nums">
        {joined}
      </td>

      {/* Status — wholesale approval, or a neutral marker for D2C */}
      <td className="px-3 py-2.5">
        {wholesale ? (
          <span
            className={clsx(
              "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
              meta.chip
            )}
          >
            <meta.Icon size={11} />
            {meta.label}
          </span>
        ) : (
          <span className="text-[11px] text-gray-400">Customer</span>
        )}
      </td>

      {/* Actions — approve / deny / revoke, wholesale only */}
      <td className="px-3 py-2.5">
        <div className="flex items-center justify-end gap-1.5">
          {busy ? (
            <Loader2 size={14} className="animate-spin text-gray-400" />
          ) : !wholesale ? (
            <span className="text-gray-300">—</span>
          ) : p.wholesale_status === "pending" ? (
            <>
              <button
                type="button"
                onClick={approve}
                className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-green-700"
              >
                <Check size={12} /> Approve
              </button>
              <button
                type="button"
                onClick={() => onPatch(p.id, { status: "denied" })}
                className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-red-300 hover:text-red-600"
              >
                <X size={12} /> Deny
              </button>
            </>
          ) : p.wholesale_status === "approved" ? (
            <button
              type="button"
              onClick={() => onPatch(p.id, { status: "denied" })}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-red-300 hover:text-red-600"
            >
              <X size={12} /> Revoke
            </button>
          ) : (
            <button
              type="button"
              onClick={approve}
              className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1.5 text-[11px] font-semibold text-gray-600 transition hover:border-green-300 hover:text-green-700"
            >
              <RotateCcw size={12} /> Approve
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}
