"use client";

import { useEffect, useState } from "react";
import { portalGet } from "@/components/portal/api";
import { pastDue, type ArBuckets } from "@/lib/arAging";

export type OpenBalance = ArBuckets & { name: string; customerid: string; pastDue: number };

/**
 * What the rep's customers owe, by customer id, from the A/R report accounting
 * posts (/api/portal/ar). `asOf` is the report's date; null while loading or
 * when no report has been posted, in which case nothing is shown about balances.
 */
export function useOpenBalances(): { asOf: string | null; byCustomer: Map<string, OpenBalance> } {
  const [state, setState] = useState<{ asOf: string | null; byCustomer: Map<string, OpenBalance> }>(() => ({
    asOf: null,
    byCustomer: new Map(),
  }));
  useEffect(() => {
    portalGet<{ asOf: string | null; rows: (ArBuckets & { name: string; customerid: string })[] }>("/api/portal/ar")
      .then((d) =>
        setState({
          asOf: d.asOf,
          byCustomer: new Map(d.rows.map((r) => [r.customerid, { ...r, pastDue: pastDue(r) }])),
        }),
      )
      // Balances are an extra on these pages: without them the page still works.
      .catch(() => {});
  }, []);
  return state;
}
