import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabaseClient";
import { useBrand } from "@/components/BrandContext";
import type { Customer } from "../types";
import {
  applyLastOrderWindow,
  applySpendBuckets,
  asList,
  type Many,
  type SpendRange,
  orIlikeClauses,
  planStatusFilter,
  type CustomerStats,
  type LastOrderWindow,
} from "./queryHelpers";
import { fetchOpenOrderCustomerIds } from "@/lib/orderStage";

/**
 * Represents a Supabase PostgREST query builder that supports
 * the filter methods used in applyFilters.
 */
interface FilterableQuery<T> {
  or: (filters: string) => T;
  eq: (column: string, value: string) => T;
  gt: (column: string, value: string | number) => T;
  gte: (column: string, value: string | number) => T;
  lt: (column: string, value: string | number) => T;
  is: (column: string, value: null) => T;
  in: (column: string, values: string[]) => T;
  not: (column: string, operator: string, value: string) => T;
}

/* Open-order ids ride in the request URL, so the list can't grow unbounded.
   Well above any plausible number of simultaneously-open orders. */
const OPEN_ID_URL_CAP = 300;

export type WholesaleSpendBucket =
  | ""
  | "lt1k"
  | "1kto5k"
  | "5kto25k"
  | "25kto100k"
  | "100kplus";

type Params = {
  page: number;
  pageSize: number;
  search: string;
  /** Selected status buckets. Empty means "All" — no status restriction. */
  statuses: string[];
  /** One choice or several; empty means no restriction. */
  channel: Many<string>;
  agency: Many<string>;
  states: string[];
  repeatOnly: boolean;
  spendBucket: Many<WholesaleSpendBucket>;
  /** Recency buckets over last_order_date. Empty means no restriction. */
  lastOrder?: Many<LastOrderWindow>;
  /** Only customers with a live estimate or in-flight Fishbowl order. */
  openOnly?: boolean;
  sortColumn: string;
  sortDir: "asc" | "desc";
  enabled?: boolean;
  /** When set, only these customerids are eligible (email-status filter).
      An empty-match sentinel like ["__none__"] yields zero rows. */
  restrictIds?: string[];
};

/* -------------------------------------------------- */
/* Shared Filter Builder */
/* -------------------------------------------------- */

const WHOLESALE_SPEND_RANGES: Record<string, SpendRange> = {
  lt1k: [null, 1000],
  "1kto5k": [1000, 5000],
  "5kto25k": [5000, 25000],
  "25kto100k": [25000, 100000],
  "100kplus": [100000, null],
};

export function applyFilters<T extends FilterableQuery<T>>(
  query: T,
  search: string,
  statuses: string[],
  channel: Many<string>,
  agency?: Many<string>,
  repeatOnly?: boolean,
  spendBucket?: Many<WholesaleSpendBucket>,
  states?: string[],
  /** Customers with a live estimate/in-flight order — treated as active. */
  openOrderIds?: string[],
  lastOrder?: Many<LastOrderWindow>,
  /** Narrow to the open-order set rather than just treating it as active. */
  openOnly?: boolean,
): T {
  if (search.trim()) {
    query = query.or(
      orIlikeClauses(
        ["name", "customerid", "bill_to_state", "agency_code", "rep_name"],
        search,
      ),
    );
  }

  const channels = asList(channel);
  if (channels.length > 0) {
    query = query.in("channel", channels);
  }

  const agencies = asList(agency);
  if (agencies.length > 0) {
    query = query.in("agency_code", agencies);
  }

  if (states && states.length > 0) {
    query = query.in("bill_to_state", states);
  }

  if (statuses.length > 0) {
    /* Customers with a live estimate or in-flight order count as active
       regardless of dates, so they're pulled INTO the active bucket and pushed
       OUT of the lapsed ones. Filtering happens in the query (not on the
       fetched page) so the dropdown, the counts and the rows all agree.

       Empty list → the clauses collapse to the plain date logic. */
    const openList = (openOrderIds ?? []).filter(Boolean);
    const openCsv = openList.length > 0 ? `(${openList.join(",")})` : null;

    const plan = planStatusFilter(statuses, openCsv, "customerid");
    if (plan.or) query = query.or(plan.or);
    if (plan.excludeOpen && openCsv) {
      query = query.not("customerid", "in", openCsv);
    }
  }

  if (repeatOnly) {
    query = query.gt("lifetime_orders", 1);
  }

  query = applyLastOrderWindow(query, lastOrder);

  if (openOnly) {
    // No open orders (or the id list is too big to send) → match nothing
    // rather than silently returning every customer.
    const ids = (openOrderIds ?? []).filter(Boolean);
    query = query.in("customerid", ids.length > 0 ? ids : ["__none__"]);
  }

  query = applySpendBuckets(query, spendBucket, WHOLESALE_SPEND_RANGES);

  return query;
}

/* -------------------------------------------------- */
/* Hook */
/* -------------------------------------------------- */

export function useCustomers({
  page,
  pageSize,
  search,
  statuses,
  channel,
  agency,
  states,
  repeatOnly,
  spendBucket,
  lastOrder,
  openOnly,
  sortColumn,
  sortDir,
  enabled = true,
  restrictIds,
}: Params) {
  const { brand } = useBrand();

  const [customers, setCustomers] =
    useState<Customer[]>([]);
  const [loading, setLoading] =
    useState(false);
  const [totalCount, setTotalCount] =
    useState(0);
  const [channelOptions, setChannelOptions] =
    useState<{ label: string; value: string }[]>([]);
  const [agencyOptions, setAgencyOptions] =
    useState<{ label: string; value: string }[]>([]);
  const [stateOptions, setStateOptions] =
    useState<{ label: string; value: string }[]>([]);
  const [stats, setStats] = useState<CustomerStats>({
    all: 0,
    active: 0,
    atRisk: 0,
    churned: 0,
  });
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    async function load() {
      setLoading(true);

      const from = page * pageSize;
      const to = from + pageSize - 1;

      /* Customers with a live estimate or in-flight order — they read as active
         no matter how old their last completed order is. Fetched once per load
         and threaded through every query below so rows, pills and counts can't
         disagree. Capped because these ids ride in the request URL; past the
         cap we fall back to date-only status rather than send a broken query. */
      const openIdSet = await fetchOpenOrderCustomerIds(supabase);
      const openOrderIds =
        openIdSet.size > 0 && openIdSet.size <= OPEN_ID_URL_CAP
          ? [...openIdSet]
          : undefined;
      if (openIdSet.size > OPEN_ID_URL_CAP) {
        console.warn(
          `useCustomers: ${openIdSet.size} customers have open orders, above the ${OPEN_ID_URL_CAP} cap — status falls back to last-order dates.`,
        );
      }

      /* ---------------------------
         TABLE QUERY (Paginated)
      ---------------------------- */

      let tableQuery = supabase
        .from("customer_summary")
        .select("*", { count: "exact" });

      tableQuery = applyFilters(
        tableQuery,
        search,
        statuses,
        channel,
        agency,
        repeatOnly,
        spendBucket,
        states,
        openOrderIds,
        lastOrder,
        openOnly,
      );

      if (brand !== "all") {
        tableQuery = tableQuery.ilike("brands_purchased", `%${brand}%`);
      }

      if (restrictIds) {
        tableQuery = tableQuery.in("customerid", restrictIds);
      }

      tableQuery = tableQuery
        .order(sortColumn, {
          ascending: sortDir === "asc",
          nullsFirst: false,
        })
        .order("customerid", {
          ascending: false,
        })
        .range(from, to);

      const { data, count, error } =
        await tableQuery;

      /* ---------------------------
         STATS (exact, uncapped)

         One head-only count per status bucket. The previous version pulled
         last_order_date for up to 5,000 matching rows and bucketed them in
         JS, which both transferred a lot of data and silently under-counted
         once a filter matched more than the cap. `head: true` transfers no
         rows at all and the count is exact however large the table gets.

         Counts reflect the rest of the filter selection but ignore the status
         dimension, so the Active / At Risk / Churned numbers stay meaningful
         whichever one is currently selected.
      ---------------------------- */

      function countFor(bucket: "" | "active" | "at_risk" | "churned") {
        let q = supabase
          .from("customer_summary")
          .select("customerid", { count: "exact", head: true });
        q = applyFilters(
          q,
          search,
          bucket ? [bucket] : [],
          channel,
          agency,
          repeatOnly,
          spendBucket,
          states,
          openOrderIds,
          lastOrder,
          openOnly,
        );
        if (brand !== "all") {
          q = q.ilike("brands_purchased", `%${brand}%`);
        }
        if (restrictIds) {
          q = q.in("customerid", restrictIds);
        }
        return q;
      }

      const [allRes, activeRes, atRiskRes, churnedRes] = await Promise.all([
        countFor(""),
        countFor("active"),
        countFor("at_risk"),
        countFor("churned"),
      ]);

      if (!cancelled) {
        if (error) {
          console.error(error);
          // Surface the failure instead of leaving the previous page's rows
          // on screen looking like a valid result for the new filters.
          setError(error.message || "Couldn't load customers.");
          setCustomers([]);
          setTotalCount(0);
          setStats({ all: 0, active: 0, atRisk: 0, churned: 0 });
        } else {
          setError(null);
          /* Stamp the flag onto each row so the badge matches the bucket the
             row was selected into — the table shouldn't re-derive status from
             dates and contradict the filter that produced it. */
          setCustomers(
            ((data as Customer[]) ?? []).map((c) => ({
              ...c,
              has_open_order: openIdSet.has(c.customerid),
            })),
          );
          setTotalCount(count ?? 0);
          setStats({
            all: allRes.count ?? 0,
            active: activeRes.count ?? 0,
            atRisk: atRiskRes.count ?? 0,
            churned: churnedRes.count ?? 0,
          });
        }

        setLoading(false);
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [
    page,
    pageSize,
    search,
    statuses,
    channel,
    agency,
    states,
    repeatOnly,
    spendBucket,
    lastOrder,
    openOnly,
    sortColumn,
    sortDir,
    brand,
    enabled,
    restrictIds,
  ]);

  /* ---------------------------
     Channel + Agency Options
  ---------------------------- */

  useEffect(() => {
    async function loadChannels() {
      const { data } =
        await supabase
          .from("customer_summary")
          .select("channel")
          .not("channel", "is", null);

      if (!data) return;

      const unique = Array.from(
        new Set(data.map((d) => d.channel))
      ).sort();

      setChannelOptions(
        unique.map((c) => ({
          label: c,
          value: c,
        }))
      );
    }

    async function loadAgencies() {
      const { data } = await supabase
        .from("customer_summary")
        .select("agency_code")
        .not("agency_code", "is", null)
        .neq("agency_code", "");

      if (!data) return;

      const codes = new Set<string>();
      for (const row of data) {
        if (row.agency_code) codes.add(row.agency_code);
      }
      setAgencyOptions(
        Array.from(codes)
          .sort((a, b) => {
            const na = parseInt(a, 10);
            const nb = parseInt(b, 10);
            if (!isNaN(na) && !isNaN(nb)) return na - nb;
            return a.localeCompare(b);
          })
          .map((n) => ({ label: n, value: n }))
      );
    }

    async function loadStates() {
      const { data } = await supabase
        .from("customer_summary")
        .select("bill_to_state")
        .not("bill_to_state", "is", null)
        .neq("bill_to_state", "");

      if (!data) return;

      const unique = Array.from(
        new Set(data.map((d) => d.bill_to_state as string).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b));

      setStateOptions(unique.map((s) => ({ label: s, value: s })));
    }

    loadChannels();
    loadAgencies();
    loadStates();
  }, []);

  return {
    customers,
    loading,
    error,
    totalCount,
    channelOptions,
    agencyOptions,
    stateOptions,
    stats,
  };
}
