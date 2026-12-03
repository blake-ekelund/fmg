/**
 * Which sales territory a NEW wholesale customer belongs to, inferred from the
 * customers Fishbowl already has (Blake, 2026-12-03: "infer from Fishbowl").
 *
 * There is no territory table anywhere — the agency lives only as custom
 * fields on each Fishbowl customer (parseCustomerTerritory). But location
 * predicts it almost perfectly. Read live 2026-12-03 over the 1,325 customers
 * with an SO since 2025:
 *   - state alone picks the right agency code 97.4% of the time (49 states);
 *   - the 3-digit ZIP prefix 97.6%, the full ZIP 99.5% (but sparse).
 * The misses are a handful of one-off accounts per state (a stray 195 in TX),
 * not split territories — except Ohio, where GMA runs several codes (178 for
 * 54 customers, then 205/168/171), which a ZIP prefix can resolve.
 *
 * NI HOUSE (code 100) is a real territory, not a fallback: it is what every
 * customer in IL, IN, NJ, PA, VA, MD, NY, DE and WV carries. It is also the
 * answer when we have nothing to go on.
 *
 * So: vote by the customer's 3-digit ZIP prefix when that prefix has enough
 * recent customers who agree; otherwise vote by state; otherwise house. The
 * winning CODE decides; its agency NAME is the spelling most customers with
 * that code carry, because the free-text field has typos ("KETIH SMITH",
 * "SALES PRODCUERS") that a vote on name would split.
 *
 * Pure — the Fishbowl read lives in lib/fishbowlTerritory.ts.
 */

export type TerritorySample = {
  state: string | null;
  zip: string | null;
  agency: string | null;
  code: string | null;
  /** Last SO date (ISO) — recent customers outvote dormant ones. */
  lastSo: string | null;
};

export type InferredTerritory = {
  agency: string;
  code: string;
  /** What decided it, for the approval screen ("3 of 3 customers in ZIP 432…"). */
  basis: "zip3" | "state" | "house";
  /** Customers that agreed / customers counted, in the group that decided. */
  agree: number;
  of: number;
};

export const HOUSE_TERRITORY = { agency: "NI HOUSE", code: "100" } as const;

/** A ZIP prefix overrides the state only with this much evidence. */
const ZIP3_MIN_CUSTOMERS = 3;
const ZIP3_MIN_SHARE = 0.8;

type Tally = Map<string, number>; // code → weight

export type TerritoryIndex = {
  byState: Map<string, Tally>;
  byZip3: Map<string, Tally>;
  /** code → canonical agency name. */
  names: Map<string, string>;
};

const normState = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();
const zip3 = (z: string | null | undefined) => {
  const d = (z ?? "").replace(/\D/g, "");
  return d.length >= 5 ? d.slice(0, 3) : "";
};

/**
 * Build the vote tables. `recentSince` (ISO date) picks the customers that
 * count fully; older ones only count where no recent customer exists for that
 * state/prefix, so a territory that changed hands follows today's accounts.
 */
export function buildTerritoryIndex(
  samples: TerritorySample[],
  recentSince: string,
): TerritoryIndex {
  const usable = samples.filter((s) => s.code && s.agency && normState(s.state));
  const recent = usable.filter((s) => (s.lastSo ?? "") >= recentSince);

  const tallyBy = (rows: TerritorySample[], key: (s: TerritorySample) => string) => {
    const out = new Map<string, Tally>();
    for (const s of rows) {
      const k = key(s);
      if (!k) continue;
      const t = out.get(k) ?? new Map<string, number>();
      t.set(s.code as string, (t.get(s.code as string) ?? 0) + 1);
      out.set(k, t);
    }
    return out;
  };

  const byState = tallyBy(recent, (s) => normState(s.state));
  for (const [k, t] of tallyBy(usable, (s) => normState(s.state))) {
    if (!byState.has(k)) byState.set(k, t);
  }
  const byZip3 = tallyBy(recent, (s) => zip3(s.zip));

  // Canonical spelling per code: the most common name across all customers.
  const nameVotes = new Map<string, Map<string, number>>();
  for (const s of usable) {
    const code = s.code as string;
    const name = (s.agency as string).trim().toUpperCase();
    const m = nameVotes.get(code) ?? new Map<string, number>();
    m.set(name, (m.get(name) ?? 0) + 1);
    nameVotes.set(code, m);
  }
  const names = new Map<string, string>();
  for (const [code, m] of nameVotes) names.set(code, top(m)[0]);
  names.set(HOUSE_TERRITORY.code, names.get(HOUSE_TERRITORY.code) ?? HOUSE_TERRITORY.agency);

  return { byState, byZip3, names };
}

/** [winner, its weight, total weight]. Ties break on the lower code, stably. */
function top(t: Map<string, number>): [string, number, number] {
  let best = "";
  let bestN = -1;
  let total = 0;
  for (const [k, n] of [...t.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    total += n;
    if (n > bestN) {
      best = k;
      bestN = n;
    }
  }
  return [best, bestN, total];
}

export function inferTerritory(
  index: TerritoryIndex,
  where: { state?: string | null; zip?: string | null },
): InferredTerritory {
  const named = (code: string) => index.names.get(code) ?? code;

  const z = index.byZip3.get(zip3(where.zip));
  if (z) {
    const [code, n, of] = top(z);
    if (of >= ZIP3_MIN_CUSTOMERS && n / of >= ZIP3_MIN_SHARE) {
      return { agency: named(code), code, basis: "zip3", agree: n, of };
    }
  }
  const s = index.byState.get(normState(where.state));
  if (s) {
    const [code, n, of] = top(s);
    return { agency: named(code), code, basis: "state", agree: n, of };
  }
  return { ...HOUSE_TERRITORY, basis: "house", agree: 0, of: 0 };
}

/**
 * Blake's spec for a new web wholesale customer (2026-12-03), split by where
 * Fishbowl actually keeps each field. Read live: a CUSTOMER record carries
 * only Territory Agency, Territory Code, Territory Sales Rep Name, Customer
 * Since, Customer Number and Historic Sales Data. The four "Order …" fields
 * belong to each SALES ORDER (CF-Order Agency etc., set per push in
 * estimateRowsForOrder), not to the customer.
 */
export function newCustomerCustomFields(
  t: InferredTerritory,
  today: Date = new Date(),
): Record<string, string> {
  return {
    "Territory Agency": t.agency,
    "Territory Code": t.code,
    // Blake: "would just be the Agency Name". Existing customers mostly carry
    // a person here (or NOT REP ASSIGNED) — a rep can overwrite it later.
    "Territory Sales Rep Name": t.agency,
    // Same M/D/YYYY shape the existing records use ("5/2/2019").
    "Customer Since": `${today.getMonth() + 1}/${today.getDate()}/${today.getFullYear()}`,
  };
}

/** The order-level fields on a new web customer's sales orders. "NOT REP
 *  ASSIGNED" is the spelling Fishbowl already uses on 550+ customers (Blake
 *  wrote "REP NOT ASSIGNED"); matching it keeps reports grouping together. */
export const WEB_ORDER_CUSTOM_FIELDS = {
  "Order Agency": HOUSE_TERRITORY.agency,
  "Order Rep": "NOT REP ASSIGNED",
  "Order Source": "WEB",
  "Order Agency Code": HOUSE_TERRITORY.code,
} as const;
