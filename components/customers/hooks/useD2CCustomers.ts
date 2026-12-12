import { useState, useEffect } from "react";
import { supabase } from "@/lib/supabaseClient";
import type { D2CCustomer } from "../types";
import type { BrandFilter } from "@/types/brand";
import {
  applyLastOrderWindow,
  applySpendBuckets,
  type Many,
  type SpendRange,
  orIlikeClauses,
  planStatusFilter,
  type CustomerStats,
  type LastOrderWindow,
} from "./queryHelpers";

export type D2CSpendBucket =
  | ""
  | "lt50"
  | "50to100"
  | "100to250"
  | "250to1000"
  | "1000plus";

type Params = {
  page: number;
  pageSize: number;
  search: string;
  /** Selected status buckets. Empty means "All" — no status restriction. */
  statuses: string[];
  states: string[];
  repeatOnly: boolean;
  /** One choice or several; empty means no restriction. */
  spendBucket: Many<D2CSpendBucket>;
  /** Recency buckets over last_order_date. Empty means no restriction. */
  lastOrder?: Many<LastOrderWindow>;
  /** The top bar's brand switch: one brand = only shoppers who have bought it. */
  brand?: BrandFilter;
  sortColumn: string;
  sortDir: "asc" | "desc";
  enabled: boolean;
  /** When set, only these person_keys are eligible (email-status filter).
      An empty-match sentinel like ["__none__"] yields zero rows. */
  restrictIds?: string[];
};

/**
 * Structural type covering the chain methods applyD2CFilters needs. Used
 * instead of a concrete PostgrestFilterBuilder so callers can pass either
 * a freshly-selected query (PostgrestFilterBuilder) or any other compatible
 * builder, without TypeScript chasing the generic parameters of supabase-js.
 */
interface FilterableD2CQuery<T> {
  or: (filters: string) => T;
  gt: (column: string, value: string | number) => T;
  gte: (column: string, value: string | number) => T;
  lt: (column: string, value: string | number) => T;
  is: (column: string, value: null) => T;
  not: (column: string, operator: string, value: string) => T;
  in: (column: string, values: string[]) => T;
  ilike: (column: string, pattern: string) => T;
}

/**
 * Where the D2C list reads from. The plain summary has no brand, so a brand
 * scope reads the view that adds brands_purchased (migration
 * 20261212000000). Every query for the list — rows, counts, select-all,
 * export — must go through this with the same brand, or a send could reach
 * shoppers the list isn't showing.
 */
export function d2cSummarySource(brand: BrandFilter | undefined): string {
  return brand && brand !== "all" ? "d2c_customer_summary_brands" : "d2c_customer_summary";
}

/** Plain words for the list when the brand view isn't in the database yet. */
function d2cLoadError(error: { code?: string; message?: string }, brand: BrandFilter | undefined): string {
  const missing = error.code === "PGRST205" || error.code === "42P01" || /d2c_customer_summary_brands/.test(error.message ?? "");
  if (missing && brand && brand !== "all") {
    return `The ${brand} shopper list isn't switched on yet. Set the brand switch at the top of the page to All to see every shopper, and ask Blake to run the database update (migration 20261212000000).`;
  }
  return error.message || "Couldn't load customers.";
}

/**
 * Apply the d2c-specific filters (search, status, repeat, spend bucket) to
 * either the paginated list query or the stats / select-all query. Shared so
 * the two stay in sync.
 */
const D2C_SPEND_RANGES: Record<string, SpendRange> = {
  lt50: [null, 50],
  "50to100": [50, 100],
  "100to250": [100, 250],
  "250to1000": [250, 1000],
  "1000plus": [1000, null],
};

export function applyD2CFilters<T extends FilterableD2CQuery<T>>(
  q: T,
  args: {
    search: string;
    statuses: string[];
    repeatOnly: boolean;
    spendBucket: Many<D2CSpendBucket>;
    lastOrder?: Many<LastOrderWindow>;
    states?: string[];
    /** Pair with d2cSummarySource(brand): the column only exists on that view. */
    brand?: BrandFilter;
  },
): T {
  let out = q;
  if (args.brand && args.brand !== "all") {
    out = out.ilike("brands_purchased", `%${args.brand}%`);
  }
  if (args.search.trim()) {
    out = out.or(
      orIlikeClauses(["name", "email", "bill_to_state"], args.search),
    );
  }
  if (args.states && args.states.length > 0) {
    out = out.in("bill_to_state", args.states);
  }
  if (args.statuses.length > 0) {
    // D2C has no open-order concept, so the plan is purely the date-range
    // union; the same helper keeps the two lists' bucket definitions in sync.
    const plan = planStatusFilter(args.statuses, null, "person_key");
    if (plan.or) out = out.or(plan.or);
  }
  if (args.repeatOnly) {
    out = out.gt("lifetime_orders", 1);
  }
  out = applyLastOrderWindow(out, args.lastOrder);
  return applySpendBuckets(out, args.spendBucket, D2C_SPEND_RANGES);
}

export function useD2CCustomers({
  page,
  pageSize,
  search,
  statuses,
  states,
  repeatOnly,
  spendBucket,
  lastOrder,
  brand,
  sortColumn,
  sortDir,
  enabled,
  restrictIds,
}: Params) {
  const [customers, setCustomers] = useState<D2CCustomer[]>([]);
  const [loading, setLoading] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [stats, setStats] = useState<CustomerStats>({
    all: 0,
    active: 0,
    atRisk: 0,
    churned: 0,
  });
  const [stateOptions, setStateOptions] = useState<{ label: string; value: string }[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;

    async function load() {
      setLoading(true);

      const from = page * pageSize;
      const to = from + pageSize - 1;

      // Pin the builder to its concrete type before passing it through the
      // generic applyD2CFilters, then chain order/range on the concrete type —
      // chaining on the generic return trips TS2589 ("excessively deep").
      const source = d2cSummarySource(brand);
      let baseQuery = supabase
        .from(source)
        .select("*", { count: "exact" });
      baseQuery = applyD2CFilters(baseQuery, {
        search,
        statuses,
        repeatOnly,
        spendBucket,
        states,
        lastOrder,
        brand,
      });
      if (restrictIds) {
        baseQuery = baseQuery.in("person_key", restrictIds);
      }
      const tableQuery = baseQuery
        .order(sortColumn, { ascending: sortDir === "asc", nullsFirst: false })
        .order("person_key", { ascending: false })
        .range(from, to);


      // Stats: one head-only count per bucket. Same filters EXCEPT status, so
      // the counts show the distribution across active/at-risk/churned for the
      // rest of the user's selection. `head: true` transfers no rows, so this
      // is exact at any table size — the old version capped at 10,000 matching
      // rows and silently under-counted past that.
      function countFor(bucket: "" | "active" | "at_risk" | "churned") {
        let q = supabase
          .from(source)
          .select("person_key", { count: "exact", head: true });
        q = applyD2CFilters(q, {
          search,
          statuses: bucket ? [bucket] : [],
          repeatOnly,
          spendBucket,
          states,
          lastOrder,
          brand,
        });
        if (restrictIds) {
          q = q.in("person_key", restrictIds);
        }
        return q;
      }

      // The rows and the counts go out together (one after the other, each
      // filter change waited twice as long). The rows are shown as soon as
      // they arrive; the counts fill in behind them. With no status picked,
      // "all" is the table's own count, so that query is skipped.
      const countsRequest = Promise.all([
        statuses.length > 0 ? countFor("").then((r) => r.count) : null,
        countFor("active").then((r) => r.count),
        countFor("at_risk").then((r) => r.count),
        countFor("churned").then((r) => r.count),
      ]);
      const { data, count, error } = await tableQuery;

      if (!cancelled) {
        if (error) {
          console.error(error);
          // Don't leave the previous filter's rows on screen as if they were
          // a valid result for the new one.
          setError(d2cLoadError(error, brand));
          setCustomers([]);
          setTotalCount(0);
          setStats({ all: 0, active: 0, atRisk: 0, churned: 0 });
        } else {
          setError(null);
          setCustomers((data as D2CCustomer[]) ?? []);
          setTotalCount(count ?? 0);
        }
        setLoading(false);
      }

      const [all, active, atRisk, churned] = await countsRequest;
      if (!cancelled && !error) {
        setStats({
          all: all ?? count ?? 0,
          active: active ?? 0,
          atRisk: atRisk ?? 0,
          churned: churned ?? 0,
        });
      }
    }

    load();
    return () => { cancelled = true; };
  }, [page, pageSize, search, statuses, states, repeatOnly, spendBucket, lastOrder, brand, sortColumn, sortDir, enabled, restrictIds]);

  /* Distinct billing states for the filter dropdown (only when this view is
     active, so the wholesale page doesn't query the D2C summary needlessly). */
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    async function loadStates() {
      const { data } = await supabase
        .from("d2c_customer_summary")
        .select("bill_to_state")
        .not("bill_to_state", "is", null)
        .neq("bill_to_state", "");
      if (cancelled || !data) return;
      const unique = Array.from(
        new Set(data.map((d) => d.bill_to_state as string).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b));
      setStateOptions(unique.map((s) => ({ label: s, value: s })));
    }
    loadStates();
    return () => { cancelled = true; };
  }, [enabled]);

  return { customers, loading, error, totalCount, stats, stateOptions };
}
