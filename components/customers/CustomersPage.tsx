"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { Mail, Workflow, X } from "lucide-react";
import { setMany, useShiftSelect } from "@/lib/useShiftSelect";
import clsx from "clsx";
import { supabase } from "@/lib/supabaseClient";
import { useBrand } from "@/components/BrandContext";
import PageMeta from "@/components/PageMeta";
import {
  useCustomers,
  applyFilters,
  type WholesaleSpendBucket,
} from "./hooks/useCustomers";
import {
  useD2CCustomers,
  applyD2CFilters,
  d2cSummarySource,
  type D2CSpendBucket,
} from "./hooks/useD2CCustomers";
import CustomersFilters from "./CustomersFilters";
import CustomersTable from "./CustomersTable";
import CustomerListCards from "./CustomerListCards";
import type { CustomerViewMode } from "./constants";
import type { Customer, D2CCustomer } from "./types";
import AssignWorkflowModal from "./AssignWorkflowModal";
import ComposeEmailModal from "./ComposeEmailModal";
import { Num, wholeNumber } from "@/components/sales/cube/parts";
import { useSuppressionFlags } from "./hooks/useSuppressionFlags";
import { useEmailQuality, QUALITY_FILTERS } from "./hooks/useEmailQuality";
import { useCampaignSkips } from "./hooks/useCampaignSkips";
import { LAST_ORDER_OPTIONS, type LastOrderWindow } from "./hooks/queryHelpers";
import { fetchOpenOrderCustomerIds } from "@/lib/orderStage";

/** Email-status filter values. The first three come from the suppression list
 *  (addresses that went bad after we mailed them); the rest from the address
 *  itself (nothing to mail, or nothing worth mailing). */
const EMAIL_FLAG_OPTIONS = [
  { label: "Email bounced", value: "bounced" },
  { label: "Unsubscribed / complained", value: "unsubscribed" },
  { label: "New email on file", value: "changed" },
  { label: "No email on file", value: "no_email" },
  { label: "Invalid / likely typo", value: "bad_address" },
  { label: "Role address (info@, sales@…)", value: "role_address" },
  { label: "Last campaign didn't send", value: "campaign_blocked" },
];

type SortDir = "asc" | "desc";
type SortColumn =
  | "name"
  | "last_order_date"
  | "last_order_amount"
  | "sales_2026"
  | "sales_2025"
  | "sales_2024"
  | "sales_2023";

const PAGE_SIZE = 25;

const D2C_SPEND_OPTIONS = [
  { label: "Any spend", value: "" },
  { label: "Less than $50", value: "lt50" },
  { label: "$50 – $100", value: "50to100" },
  { label: "$100 – $250", value: "100to250" },
  { label: "$250 – $1,000", value: "250to1000" },
  { label: "$1,000+", value: "1000plus" },
];

const WHOLESALE_SPEND_OPTIONS = [
  { label: "Any spend", value: "" },
  { label: "Less than $1k", value: "lt1k" },
  { label: "$1k – $5k", value: "1kto5k" },
  { label: "$5k – $25k", value: "5kto25k" },
  { label: "$25k – $100k", value: "25kto100k" },
  { label: "$100k+", value: "100kplus" },
];

export default function CustomersPage({
  viewMode = "wholesale",
  onModeChange,
  active = true,
}: {
  viewMode?: CustomerViewMode;
  /** Given by the page: shows the Wholesale / D2C switch at the start of the toolbar. */
  onModeChange?: (mode: CustomerViewMode) => void;
  /** False for the list kept loaded behind the one on screen (it must not set the page title). */
  active?: boolean;
}) {
  // Both lists are brand-scoped by the top bar's switch (wholesale: accounts
  // that bought the brand, see useCustomers; D2C: shoppers who bought it, see
  // d2cSummarySource). Export and select-all-matching have to honour the same
  // scope or they reach outside the rows the user can actually see.
  const { brand, setBrand } = useBrand();

  const [page, setPage] = useState(0);

  const [search, setSearch] = useState("");
  // The list waits for a pause in typing; a query per letter made search crawl.
  const [searchQuery, setSearchQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setSearchQuery(search), 250);
    return () => clearTimeout(t);
  }, [search]);
  /* Status is a multi-select: empty array = "All". The buckets are date
     ranges over last_order_date, so selecting several is a plain union. */
  const [statuses, setStatuses] = useState<string[]>([]);
  /* Every filter below takes several choices; an empty list means "all". */
  const [channel, setChannel] = useState<string[]>([]);
  const [agency, setAgency] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);

  /* Repeat-customer + lifetime-spend filters. The spend bucket string values
     differ between D2C (lt50, 50to100, …) and wholesale (lt1k, 1kto5k, …);
     each route mounts its own CustomersPage so the values don't leak across. */
  const [repeatOnly, setRepeatOnly] = useState(false);
  const [spendBucket, setSpendBucket] = useState<string[]>([]);

  /* Email-status filter: bounced / unsubscribed / address-changed. The
     matching customer ids come from the suppression list (small), and ride
     into the server query as an .in() restriction so pagination, counts and
     select-all stay exact. */
  const [emailFlag, setEmailFlag] = useState<string[]>([]);
  const suppression = useSuppressionFlags();
  const quality = useEmailQuality(viewMode);
  const skips = useCampaignSkips(viewMode);

  /* Recency + open-order filters. Open orders are a wholesale idea only:
     every D2C shopper shares one storefront account in Fishbowl, so an
     open-order lookup by customerid would flag all of them at once. */
  const [lastOrder, setLastOrder] = useState<LastOrderWindow[]>([]);
  const [openOnly, setOpenOnly] = useState(false);

  const emailFlagIds = useMemo(() => {
    if (emailFlag.length === 0) return undefined;

    /** The customers one email status covers; null while its source loads. */
    const idsFor = (flag: string): string[] | null => {
      // Whatever happened on the last send, straight from the recipient rows.
      if (flag === "campaign_blocked") {
        return skips.loaded ? [...skips.byRef.keys()] : null;
      }

      // Address-quality filters read the contact view, not the suppression list.
      const issues = QUALITY_FILTERS[flag];
      if (issues) {
        if (!quality.loaded) return null;
        const ids: string[] = [];
        for (const [ref, info] of quality.byRef) {
          if (issues.includes(info.issue)) ids.push(ref);
        }
        return ids;
      }

      if (!suppression.loaded) return null;
      const prefix = `${viewMode === "d2c" ? "d2c" : "wholesale"}:`;
      const ids: string[] = [];
      for (const [key, info] of suppression.byCustomer) {
        if (!key.startsWith(prefix)) continue;
        const matches =
          flag === "changed"
            ? info.addressChanged
            : flag === "bounced"
              ? info.source === "bounce" && !info.addressChanged
              : (info.source === "link" || info.source === "manual" || info.source === "complaint") &&
                !info.addressChanged;
        if (matches) ids.push(key.slice(prefix.length));
      }
      return ids;
    };

    // Several statuses picked = anyone in any of them.
    const all = new Set<string>();
    for (const flag of emailFlag) {
      const ids = idsFor(flag);
      if (ids === null) return undefined; // still loading: don't restrict yet
      for (const id of ids) all.add(id);
    }
    // Filter active but nothing matches → impossible id so the query returns
    // zero rows instead of silently dropping the restriction.
    return all.size > 0 ? [...all] : ["__none__"];
  }, [emailFlag, suppression, quality, skips, viewMode]);

  const [sortColumn, setSortColumn] =
    useState<SortColumn>("last_order_date");
  const [sortDir, setSortDir] =
    useState<SortDir>("desc");

  const [downloading, setDownloading] = useState(false);

  /* A banner when an export or select-all hits its row cap, so a filtered
     view that exceeds the cap doesn't silently return a partial set. */
  const [notice, setNotice] = useState<string | null>(null);

  /* ─── Multi-select ─── */
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [workflowModalOpen, setWorkflowModalOpen] = useState(false);
  const [emailModalOpen, setEmailModalOpen] = useState(false);

  const { noteClick, rangeFor } = useShiftSelect();

  // handleToggleSelect and handleToggleAll are defined below hooks (they need customer data)

  // Clear selection (and any stale cap notice) on page / filter / view change
  useEffect(() => {
    setSelectedIds(new Set());
    setNotice(null);
  }, [page, search, statuses, channel, agency, states, repeatOnly, spendBucket, emailFlag, lastOrder, openOnly, viewMode, brand]);

  /* Export column picker state */
  const [exportColumns, setExportColumns] = useState<Record<string, boolean>>({
    Name: true,
    ID: true,
    "Bill To Address": true,
    "Bill To City": true,
    "Bill To State": true,
    "Bill To Zip": true,
    "Ship To Address": true,
    "Ship To City": true,
    "Ship To State": true,
    "Ship To Zip": true,
    Channel: true,
    Status: true,
    "Sales 2024": true,
    "Sales 2025": true,
    "Sales 2026": true,
    "Last Order Date": true,
    Email: true,
    Phone: true,
  });

  const [d2cExportColumns, setD2cExportColumns] = useState<Record<string, boolean>>({
    Name: true,
    Email: true,
    State: true,
    Status: true,
    Orders: true,
    Revenue: true,
    "Sales 2024": true,
    "Sales 2025": true,
    "Sales 2026": true,
    "Last Order Date": true,
  });

  /* ─── Wholesale hook ─── */
  const {
    customers: wholesaleCustomers = [],
    loading: wholesaleLoading = false,
    error: wholesaleError = null,
    totalCount: wholesaleTotalCount = 0,
    channelOptions = [],
    agencyOptions = [],
    stateOptions: wholesaleStateOptions = [],
    stats: wholesaleStats = { all: 0, active: 0, atRisk: 0, churned: 0 },
  } = useCustomers({
    page,
    pageSize: PAGE_SIZE,
    search: searchQuery,
    statuses,
    channel,
    agency,
    states,
    repeatOnly,
    spendBucket: spendBucket as WholesaleSpendBucket[],
    lastOrder,
    openOnly,
    sortColumn,
    sortDir,
    enabled: viewMode === "wholesale",
    restrictIds: emailFlagIds,
  });

  /* ─── D2C hook ─── */
  const {
    customers: d2cCustomers = [],
    loading: d2cLoading = false,
    error: d2cError = null,
    totalCount: d2cTotalCount = 0,
    stateOptions: d2cStateOptions = [],
    stats: d2cStats = { all: 0, active: 0, atRisk: 0, churned: 0 },
  } = useD2CCustomers({
    page,
    pageSize: PAGE_SIZE,
    search: searchQuery,
    statuses,
    states,
    repeatOnly,
    spendBucket: spendBucket as D2CSpendBucket[],
    lastOrder,
    brand,
    sortColumn,
    sortDir,
    enabled: viewMode === "d2c",
    restrictIds: emailFlagIds,
  });

  /* ─── Active data based on view mode ─── */
  const isD2C = viewMode === "d2c";
  const loading = isD2C ? d2cLoading : wholesaleLoading;
  const loadError = isD2C ? d2cError : wholesaleError;
  const totalCount = isD2C ? d2cTotalCount : wholesaleTotalCount;
  const stats = isD2C ? d2cStats : wholesaleStats;
  const stateOptions = isD2C ? d2cStateOptions : wholesaleStateOptions;

  /* Tick or untick one customer. With Shift held, every customer on the page
     between the last box clicked and this one gets the same. */
  const handleToggleSelect = useCallback(
    (id: string) => {
      const currentCustomers = isD2C ? d2cCustomers : wholesaleCustomers;
      const pageIds = (currentCustomers ?? []).map((c) =>
        isD2C ? (c as D2CCustomer).person_key : (c as Customer).customerid
      );
      const ids = rangeFor(id, pageIds);
      setSelectedIds((prev) => setMany(prev, ids, !prev.has(id)));
    },
    [isD2C, d2cCustomers, wholesaleCustomers, rangeFor],
  );

  const handleToggleAll = useCallback(() => {
    const currentCustomers = isD2C ? d2cCustomers : wholesaleCustomers;
    const allIds = (currentCustomers ?? []).map((c) =>
      isD2C ? (c as D2CCustomer).person_key : (c as Customer).customerid
    );
    setSelectedIds((prev) => {
      const allSelected = allIds.every((id) => prev.has(id));
      if (allSelected) return new Set();
      return new Set(allIds);
    });
  }, [isD2C, d2cCustomers, wholesaleCustomers]);

  /* Select every customer that matches the current filter — not just the
     visible page. Caps at 5,000 so a runaway filter can't lock up the UI. */
  const [selectAllLoading, setSelectAllLoading] = useState(false);
  const handleSelectAllMatching = useCallback(async () => {
    setSelectAllLoading(true);
    try {
      if (isD2C) {
        // Pin the builder to its concrete type before passing it through the
        // generic applyD2CFilters, then chain range — chaining on the generic
        // return trips TS2589 ("excessively deep").
        let q = supabase.from(d2cSummarySource(brand)).select("person_key");
        q = applyD2CFilters(q, {
          search,
          statuses,
          repeatOnly,
          spendBucket: spendBucket as D2CSpendBucket[],
          states,
          lastOrder,
          brand,
        });
        // Ordered: a .range() with no stable order can drop rows.
        const { data, error } = await q.order("person_key", { ascending: true }).range(0, 4999);
        if (error) {
          // Never fall back to a wider list: selecting nobody is the safe failure.
          setNotice("Couldn't select everyone on this list. Nothing was selected. Reload the page and try again.");
          return;
        }
        if ((data?.length ?? 0) >= 5000) {
          setNotice("Selected the first 5,000 matching customers — narrow the filter to include them all.");
        }
        let ids = (data ?? []).map((r: { person_key: string }) => r.person_key);
        if (emailFlagIds) {
          const allowed = new Set(emailFlagIds);
          ids = ids.filter((id: string) => allowed.has(id));
        }
        setSelectedIds(new Set(ids));
      } else {
        let q = supabase
          .from("customer_summary")
          .select("customerid")
          .range(0, 4999);
        q = applyFilters(
          q,
          search,
          statuses,
          channel,
          agency,
          repeatOnly,
          spendBucket as WholesaleSpendBucket[],
          states,
          // The open-order id list isn't fetched for this query; when the
          // filter is on, the returned ids are intersected with it below.
          undefined,
          lastOrder,
        );
        if (brand !== "all") {
          q = q.ilike("brands_purchased", `%${brand}%`);
        }
        const { data } = await q;
        if ((data?.length ?? 0) >= 5000) {
          setNotice("Selected the first 5,000 matching customers — narrow the filter to include them all.");
        }
        let ids = (data ?? []).map((r: { customerid: string }) => r.customerid);
        if (openOnly) {
          const open = await fetchOpenOrderCustomerIds(supabase);
          ids = ids.filter((id: string) => open.has(id));
        }
        if (emailFlagIds) {
          const allowed = new Set(emailFlagIds);
          ids = ids.filter((id: string) => allowed.has(id));
        }
        setSelectedIds(new Set(ids));
      }
    } finally {
      setSelectAllLoading(false);
    }
  }, [isD2C, search, statuses, channel, agency, states, repeatOnly, spendBucket, brand, emailFlagIds, lastOrder, openOnly]);

  /* ─── Customer name map for workflow modal ─── */
  const customerNames = useMemo(() => {
    const map: Record<string, string> = {};
    if (isD2C) {
      (d2cCustomers ?? []).forEach((c) => {
        const dc = c as D2CCustomer;
        map[dc.person_key] = dc.name || dc.person_key;
      });
    } else {
      (wholesaleCustomers ?? []).forEach((c) => {
        const wc = c as Customer;
        map[wc.customerid] = wc.name || wc.customerid;
      });
    }
    return map;
  }, [isD2C, d2cCustomers, wholesaleCustomers]);

  /* Reset page when filters/sort/view change */
  useEffect(() => {
    setPage(0);
  }, [search, statuses, channel, agency, states, repeatOnly, spendBucket, emailFlag, lastOrder, openOnly, sortColumn, sortDir, brand]);

  const totalPages = totalCount > 0 ? Math.ceil(totalCount / PAGE_SIZE) : 1;
  const canGoNext = page + 1 < totalPages;
  const canGoPrev = page > 0;

  function handleSort(column: SortColumn) {
    if (column === sortColumn) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDir("asc");
    }
  }

  /* -------------------------------------------
     DOWNLOAD (Full Filtered Dataset)
  -------------------------------------------- */

  /* Wholesale column mapping */
  const columnFieldMap: Record<string, { source: "summary" | "contact"; field: string }> = {
    Name: { source: "summary", field: "name" },
    ID: { source: "summary", field: "customerid" },
    "Bill To Address": { source: "contact", field: "billto_address" },
    "Bill To City": { source: "contact", field: "billto_city" },
    "Bill To State": { source: "contact", field: "billto_state" },
    "Bill To Zip": { source: "contact", field: "billto_zip" },
    "Ship To Address": { source: "contact", field: "shipto_address" },
    "Ship To City": { source: "contact", field: "shipto_city" },
    "Ship To State": { source: "contact", field: "shipto_state" },
    "Ship To Zip": { source: "contact", field: "shipto_zip" },
    Channel: { source: "summary", field: "channel" },
    Status: { source: "summary", field: "last_order_date" },
    "Sales 2024": { source: "summary", field: "sales_2024" },
    "Sales 2025": { source: "summary", field: "sales_2025" },
    "Sales 2026": { source: "summary", field: "sales_2026" },
    "Last Order Date": { source: "summary", field: "last_order_date" },
    Email: { source: "contact", field: "email" },
    Phone: { source: "contact", field: "phone" },
  };

  /* D2C column mapping */
  const d2cFieldMap: Record<string, string> = {
    Name: "name",
    Email: "email",
    State: "bill_to_state",
    Status: "last_order_date",
    Orders: "lifetime_orders",
    Revenue: "lifetime_revenue",
    "Sales 2024": "sales_2024",
    "Sales 2025": "sales_2025",
    "Sales 2026": "sales_2026",
    "Last Order Date": "last_order_date",
  };

  async function handleDownload() {
    try {
      setDownloading(true);

      if (isD2C) {
        await handleD2CDownload();
      } else {
        await handleWholesaleDownload();
      }
    } finally {
      setDownloading(false);
    }
  }

  async function handleD2CDownload() {
    // Route through the shared builder rather than re-deriving the filters
    // here: the hand-rolled copy dropped repeatOnly/spendBucket and used an
    // unescaped search term in .or().
    let query = supabase
      .from(d2cSummarySource(brand))
      .select("*")
      .range(0, 9999);

    query = applyD2CFilters(query, {
      search,
      statuses,
      repeatOnly,
      spendBucket: spendBucket as D2CSpendBucket[],
      states,
      lastOrder,
      brand,
    });

    const { data, error } = await query;
    if (error || !data?.length) return;
    if (data.length >= 10000) {
      setNotice("Export capped at 10,000 rows — narrow the filter to include the rest.");
    }

    const selectedCols = Object.entries(d2cExportColumns)
      .filter(([, checked]) => checked)
      .map(([key]) => key);
    if (selectedCols.length === 0) return;

    const csvRows = [
      selectedCols.join(","),
      ...data.map((row: Record<string, unknown>) =>
        selectedCols.map((col) => {
          if (col === "Status") {
            const d = row["last_order_date"] as string | null;
            if (!d) return '"No Orders"';
            const days = (Date.now() - new Date(d).getTime()) / (1000 * 60 * 60 * 24);
            if (days <= 180) return '"Active"';
            if (days <= 365) return '"At Risk"';
            return '"Churned"';
          }
          const field = d2cFieldMap[col];
          return JSON.stringify((row[field] as string) ?? "");
        }).join(",")
      ),
    ];

    downloadCsv(csvRows, "d2c_customers");
  }

  async function handleWholesaleDownload() {
    let query = supabase
      .from("customer_summary")
      .select("*")
      .range(0, 4999);

    // Every filter the user set has to reach the export — repeatOnly and
    // spendBucket used to be dropped here, so a filtered view exported a
    // wider set of customers than it displayed.
    query = applyFilters(
      query,
      search,
      statuses,
      channel,
      agency,
      repeatOnly,
      spendBucket as WholesaleSpendBucket[],
      states,
    );

    if (brand !== "all") {
      query = query.ilike("brands_purchased", `%${brand}%`);
    }

    const { data, error } = await query;
    if (error || !data?.length) return;
    if (data.length >= 5000) {
      setNotice("Export capped at 5,000 rows — narrow the filter to include the rest.");
    }

    const customerIds = data.map((r: Record<string, unknown>) => r.customerid as string);
    const { data: contactData } = await supabase
      .from("customer_contact_summary")
      .select("customerid, email, phone, billto_address, billto_city, billto_state, billto_zip, shipto_address, shipto_city, shipto_state, shipto_zip")
      .in("customerid", customerIds);

    const contactMap = new Map(
      (contactData ?? []).map((c: Record<string, unknown>) => [c.customerid as string, c])
    );

    const selectedCols = Object.entries(exportColumns)
      .filter(([, checked]) => checked)
      .map(([key]) => key);
    if (selectedCols.length === 0) return;

    const csvRows = [
      selectedCols.join(","),
      ...data.map((row: Record<string, unknown>) => {
        const contact = contactMap.get(row.customerid as string) as Record<string, unknown> | undefined;
        return selectedCols.map((col) => {
          const mapping = columnFieldMap[col];
          if (!mapping) return '""';
          if (col === "Status") {
            const d = row["last_order_date"] as string | null;
            if (!d) return '"No Orders"';
            const days = (Date.now() - new Date(d).getTime()) / (1000 * 60 * 60 * 24);
            if (days <= 180) return '"Active"';
            if (days <= 365) return '"At Risk"';
            return '"Churned"';
          }
          const source = mapping.source === "contact" ? contact : row;
          return JSON.stringify((source?.[mapping.field] as string) ?? "");
        }).join(",");
      }),
    ];

    downloadCsv(csvRows, "customers");
  }

  function downloadCsv(rows: string[], prefix: string) {
    const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const date = new Date().toISOString().split("T")[0];
    link.setAttribute("download", `${prefix}_${date}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const activeExportColumns = isD2C ? d2cExportColumns : exportColumns;
  const activeSetExportColumns = isD2C ? setD2cExportColumns : setExportColumns;

  return (
    <div className="px-4 md:px-8 py-4 md:py-5 space-y-3">
      {active && <PageMeta
        title={isD2C ? "Customers: D2C" : "Customers: Wholesale"}
        description={
          isD2C
            ? "Direct-to-consumer shoppers with order history, spend, and status."
            : "Wholesale accounts with order history, spend, and status."
        }
      />}

      {/* Single-row toolbar: search · status multi-select · more filters · export */}
      <CustomersFilters
        lead={
          onModeChange ? (
            <div className="glass-seg shrink-0" role="group" aria-label="Which customers">
              {(["wholesale", "d2c"] as const).map((m) => (
                <button key={m} type="button" className="glass-btn" aria-pressed={viewMode === m} onClick={() => viewMode !== m && onModeChange(m)}>
                  {m === "d2c" ? "D2C" : "Wholesale"}
                </button>
              ))}
            </div>
          ) : null
        }
        viewMode={viewMode}
        search={search}
        setSearch={setSearch}
        statuses={statuses}
        setStatuses={setStatuses}
        channel={channel}
        setChannel={setChannel}
        channelOptions={channelOptions}
        agency={agency}
        setAgency={setAgency}
        agencyOptions={agencyOptions}
        states={states}
        setStates={setStates}
        stateOptions={stateOptions}
        repeatOnly={repeatOnly}
        setRepeatOnly={setRepeatOnly}
        spendBucket={spendBucket}
        setSpendBucket={setSpendBucket}
        spendBucketOptions={isD2C ? D2C_SPEND_OPTIONS : WHOLESALE_SPEND_OPTIONS}
        emailFlag={emailFlag}
        setEmailFlag={setEmailFlag}
        emailFlagOptions={EMAIL_FLAG_OPTIONS}
        lastOrder={lastOrder}
        setLastOrder={(v) => setLastOrder(v as LastOrderWindow[])}
        lastOrderOptions={LAST_ORDER_OPTIONS}
        openOnly={openOnly}
        setOpenOnly={viewMode === "wholesale" ? setOpenOnly : undefined}
        stats={stats}
        onDownload={handleDownload}
        downloading={downloading}
        exportColumns={activeExportColumns}
        setExportColumns={activeSetExportColumns}
      />

      {/* Brand scope. The switch lives in the top bar (and is hidden on phones),
          so say it here too: a send from this list only reaches these people. */}
      {brand !== "all" && (
        <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-brand-900/10 bg-brand-50/60 px-3 py-2 text-xs text-ink">
          <span>
            {isD2C ? (
              <>Showing only shoppers who have bought <strong>{brand === "NI" ? "Natural Inspirations" : "Sassy"}</strong>. Select all and Send email reach only them.</>
            ) : (
              <>Showing only accounts that have bought <strong>{brand === "NI" ? "Natural Inspirations" : "Sassy"}</strong>.</>
            )}
          </span>
          <button type="button" onClick={() => setBrand("all")} className="font-semibold text-brand-600 transition hover:text-brand-700">
            Show all brands
          </button>
        </div>
      )}

      {/* Row-cap notice (export / select-all) */}
      {notice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss"
            className="shrink-0 text-amber-600 transition hover:text-amber-900"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Table (md+) */}
      <CustomersTable
        customers={isD2C ? d2cCustomers : wholesaleCustomers}
        loading={loading}
        error={loadError}
        sortColumn={sortColumn}
        sortDir={sortDir}
        onSort={handleSort}
        viewMode={viewMode}
        selectedIds={selectedIds}
        onToggleSelect={handleToggleSelect}
        onSelectClick={noteClick}
        onToggleAll={handleToggleAll}
        suppression={suppression}
        quality={quality}
        skips={skips}
      />

      {/* Cards (phones) */}
      <div className="md:hidden">
        <CustomerListCards
          customers={isD2C ? d2cCustomers : wholesaleCustomers}
          loading={loading}
          viewMode={viewMode}
          selectedIds={selectedIds}
          onToggleSelect={handleToggleSelect}
          onSelectClick={noteClick}
        />
      </div>

      {/* Pagination. Extra bottom padding on phones keeps the last row clear of
          the floating action bar when a selection is active. */}
      <div
        className={clsx(
          "flex items-center justify-between gap-3 pt-2 text-xs",
          selectedIds.size > 0 && "pb-24 md:pb-0",
        )}
      >
        <span className="shrink-0 text-gray-400 tabular-nums">
          Page {page + 1} of {totalPages}
        </span>

        <div className="flex gap-2">
          <button
            disabled={!canGoPrev}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className="min-h-[40px] rounded-lg border border-gray-200 bg-white px-4 text-xs font-medium text-gray-600 transition hover:bg-gray-50 disabled:cursor-default disabled:opacity-30 md:min-h-0 md:py-1.5"
          >
            Previous
          </button>
          <button
            disabled={!canGoNext}
            onClick={() => setPage((p) => p + 1)}
            className="min-h-[40px] rounded-lg border border-gray-200 bg-white px-4 text-xs font-medium text-gray-600 transition hover:bg-gray-50 disabled:cursor-default disabled:opacity-30 md:min-h-0 md:py-1.5"
          >
            Next
          </button>
        </div>
      </div>

      {/* ─── Floating Action Bar ─── */}
      {/* On phones this is a full-width bar pinned to the bottom edge (five
          controls in a centred row overflowed a 375px screen); from md up it
          returns to the floating centred pill. */}
      {selectedIds.size > 0 && (
        <div className="sales-settle fixed inset-x-0 bottom-0 z-40 border-t border-brand-900/8 bg-white/90 px-4 pt-3 shadow-[0_-18px_40px_-28px_rgb(16_41_58/0.45)] backdrop-blur-xl [padding-bottom:calc(0.75rem+env(safe-area-inset-bottom))] md:inset-x-auto md:bottom-6 md:left-1/2 md:w-auto md:-translate-x-1/2 md:rounded-2xl md:border md:border-white md:px-3 md:py-2.5 md:shadow-[inset_0_1px_0_#fff,0_0_0_1px_rgb(16_41_58/0.06),0_28px_56px_-22px_rgb(16_41_58/0.5)]">
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-3">
            <div className="flex items-center justify-between gap-3 md:pl-2">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-ink">
                <span className="grid h-6 min-w-6 place-items-center rounded-full bg-gradient-to-b from-brand-500 to-brand-600 px-1.5 text-xs tabular-nums text-white">
                  <Num value={selectedIds.size} format={wholeNumber} />
                </span>
                selected
              </span>

              {selectedIds.size < totalCount && (
                <button
                  type="button"
                  onClick={handleSelectAllMatching}
                  disabled={selectAllLoading}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-brand-600 transition hover:bg-brand-50 hover:text-brand-700 disabled:opacity-50"
                  title={`Select all ${totalCount.toLocaleString()} customers that match the current filters, not just this page.`}
                >
                  {selectAllLoading ? "Selecting…" : `Select all ${totalCount.toLocaleString()}`}
                </button>
              )}

              <button
                type="button"
                onClick={() => setSelectedIds(new Set())}
                className="grid h-9 w-9 place-items-center rounded-xl text-ink-subtle transition hover:bg-brand-50 hover:text-ink md:hidden"
                aria-label="Clear selection"
              >
                <X size={16} />
              </button>
            </div>

            <div className="hidden h-6 w-px bg-brand-900/10 md:block" />

            <div className="flex gap-2">
              <button type="button" onClick={() => setEmailModalOpen(true)} className="glass-btn glass-btn-primary min-h-[44px] flex-1 md:min-h-0 md:flex-none">
                <Mail size={14} />
                Send email
              </button>

              <button type="button" onClick={() => setWorkflowModalOpen(true)} className="glass-btn min-h-[44px] flex-1 md:min-h-0 md:flex-none">
                <Workflow size={14} className="icon-turn" />
                Assign workflow
              </button>
            </div>

            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="hidden h-9 w-9 place-items-center rounded-xl text-ink-subtle transition hover:bg-brand-50 hover:text-ink md:grid"
              title="Clear selection"
              aria-label="Clear selection"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {/* ─── Assign Workflow Modal ─── */}
      <AssignWorkflowModal
        open={workflowModalOpen}
        onClose={() => setWorkflowModalOpen(false)}
        selectedIds={selectedIds}
        customerType={isD2C ? "d2c" : "wholesale"}
        customerNames={customerNames}
        onComplete={() => setSelectedIds(new Set())}
      />

      {/* ─── Compose Email Modal ─── */}
      <ComposeEmailModal
        open={emailModalOpen}
        onClose={() => setEmailModalOpen(false)}
        selectedIds={selectedIds}
        customerType={isD2C ? "d2c" : "wholesale"}
        customerNames={customerNames}
        onComplete={() => setSelectedIds(new Set())}
      />
    </div>
  );
}

