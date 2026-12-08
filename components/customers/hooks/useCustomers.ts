import { useState, useEffect, useRef } from "react";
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

/* The open-order list is the same whatever the filters are, so it is read
   once and kept for a minute instead of before every filter change. */
let openIdsCache: { at: number; ids: Promise<Set<string>> } | null = null;
function openOrderIdsCached(): Promise<Set<string>> {
  if (!openIdsCache || Date.now() - openIdsCache.at > 60_000) {
    openIdsCache = { at: Date.now(), ids: fetchOpenOrderCustomerIds(supabase) };
  }
  return openIdsCache.ids;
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
  /* The filters the status counts on screen were worked out for. Turning the
     page or re-sorting leaves them as they are, so they are not asked again. */
  const countedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    // A new filter choice drops the requests still out for the old one, so
    // they stop competing with it.
    const abort = new AbortController();

    async function load() {
      setLoading(true);

      const from = page * pageSize;
      const to = from + pageSize - 1;

      /* Customers with a live estimate or in-flight order — they read as active
         no matter how old their last completed order is. Fetched once per load
         and threaded through every query below so rows, pills and counts can't
         disagree. Capped because these ids ride in the request URL; past the
         cap we fall back to date-only status rather than send a broken query. */
      const openIdSet = await openOrderIdsCached();
      if (cancelled) return;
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
        .range(from, to)
        .abortSignal(abort.signal);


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
        return q.abortSignal(abort.signal);
      }

      /* The rows are asked for on their own and shown as soon as they arrive;
         the counts follow, one at a time. customer_summary is rebuilt for every
         query: alone, one takes well under a second, but five at once (the rows
         plus four counts, as it used to be) slowed each other to about three
         seconds and could hit the database's time limit. */
      const { data, count, error } = await tableQuery;

      if (!cancelled) {
        if (error) {
          console.error(error);
          // Surface the failure instead of leaving the previous page's rows
          // on screen looking like a valid result for the new filters.
          setError(error.message || "Couldn't load customers.");
          setCustomers([]);
          setTotalCount(0);
          setStats({ all: 0, active: 0, atRisk: 0, churned: 0 });
          countedFor.current = null;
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
        }

        setLoading(false);
      }

      if (cancelled || error) return;
      const filtersKey = JSON.stringify([
        search, statuses, channel, agency, states, repeatOnly, spendBucket,
        lastOrder, openOnly, brand, restrictIds, openOrderIds,
      ]);
      if (countedFor.current === filtersKey) return;
      // With no status picked, "all" is the table's own count: one query fewer.
      const all = statuses.length > 0 ? (await countFor("")).count : count;
      if (cancelled) return;
      const active = (await countFor("active")).count;
      if (cancelled) return;
      const atRisk = (await countFor("at_risk")).count;
      if (cancelled) return;
      const churned = (await countFor("churned")).count;
      if (cancelled) return;
      setStats({
        all: all ?? 0,
        active: active ?? 0,
        atRisk: atRisk ?? 0,
        churned: churned ?? 0,
      });
      countedFor.current = filtersKey;
    }

    load();

    return () => {
      cancelled = true;
      abort.abort();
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
    let cancelled = false;
    // One pass fills all three filter lists (it was three reads of the same
    // rows). Read a page at a time, in a fixed order: the API hands back at
    // most 1,000 rows a request, and there are more customers than that, so a
    // single read left choices out of the lists.
    (async () => {
      // The lists sit behind the Filters button, so they wait a moment and let
      // the first page of customers through first.
      await new Promise((r) => setTimeout(r, 1500));
      if (cancelled) return;
      type Row = { channel: string | null; agency_code: string | null; bill_to_state: string | null };
      const PAGE = 1000;
      const rows: Row[] = [];
      for (let from = 0; from < 20 * PAGE; from += PAGE) {
        const { data } = await supabase
          .from("customer_summary")
          .select("channel, agency_code, bill_to_state")
          .order("customerid", { ascending: true })
          .range(from, from + PAGE - 1);
        if (cancelled) return;
        if (!data) break;
        rows.push(...(data as Row[]));
        if (data.length < PAGE) break;
      }
      if (rows.length === 0) return;
      const distinct = (key: "channel" | "agency_code" | "bill_to_state") =>
        Array.from(new Set(rows.map((r) => r[key]).filter((v): v is string => !!v)));
      const options = (values: string[]) => values.map((v) => ({ label: v, value: v }));

      setChannelOptions(options(distinct("channel").sort()));
      setAgencyOptions(
        options(
          distinct("agency_code").sort((x, y) => {
            const nx = parseInt(x, 10);
            const ny = parseInt(y, 10);
            if (!isNaN(nx) && !isNaN(ny)) return nx - ny;
            return x.localeCompare(y);
          }),
        ),
      );
      setStateOptions(options(distinct("bill_to_state").sort((x, y) => x.localeCompare(y))));
    })();
    return () => {
      cancelled = true;
    };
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
