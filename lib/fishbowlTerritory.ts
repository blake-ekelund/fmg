import { runDataQuery } from "@/lib/fishbowl";
import { parseCustomerTerritory } from "@/lib/fishbowlEstimate";
import {
  buildTerritoryIndex,
  inferTerritory,
  type InferredTerritory,
  type TerritoryIndex,
  type TerritorySample,
} from "@/lib/territoryInference";

/**
 * Loads the territory vote tables from Fishbowl (one query over active
 * customers + their main address) and caches them for a day — territories
 * move rarely, and each read costs a Fishbowl license seat. See
 * lib/territoryInference.ts for the rule.
 */
const CACHE_MS = 24 * 3600_000;
/** Customers with an SO in the last ~2 years count fully. */
const RECENT_DAYS = 730;

let cached: { at: number; index: TerritoryIndex } | null = null;

export async function loadTerritoryIndex(): Promise<TerritoryIndex> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.index;
  // typeID 50 = the customer's main address (every active customer has one).
  const rows = await runDataQuery(`
    SELECT c.customFields, a.zip, s.code AS state,
      (SELECT MAX(so.dateIssued) FROM so WHERE so.customerId = c.id) AS lastSo
    FROM customer c
    JOIN address a ON a.accountId = c.accountId AND a.defaultFlag = 1 AND a.typeID = 50
    LEFT JOIN stateconst s ON s.id = a.stateId
    WHERE c.activeFlag = 1`);
  const samples: TerritorySample[] = rows.map((r) => {
    const t = parseCustomerTerritory(r.customFields as string | null);
    return {
      state: (r.state as string | null) ?? null,
      zip: (r.zip as string | null) ?? null,
      agency: t.agency,
      code: t.code,
      lastSo: r.lastSo ? String(r.lastSo) : null,
    };
  });
  const since = new Date(Date.now() - RECENT_DAYS * 86400_000).toISOString().slice(0, 10);
  const index = buildTerritoryIndex(samples, since);
  cached = { at: Date.now(), index };
  return index;
}

export async function territoryFor(where: {
  state?: string | null;
  zip?: string | null;
}): Promise<InferredTerritory> {
  return inferTerritory(await loadTerritoryIndex(), where);
}
