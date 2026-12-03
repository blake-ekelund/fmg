/**
 * Street-address matching for wholesale sign-up: "is a Fishbowl customer
 * already at this address?" Pure, so it's testable without the database.
 *
 * A shop that signs up under a new business name (or a new buyer's email) is
 * still the same customer if it ships to the same door. We compare the house
 * number exactly, the ZIP's first five digits exactly, and the street name
 * after folding the usual spellings ("EAST" = "E", "STREET" = "ST", unit
 * designators dropped), allowing one side to omit the suffix or a direction.
 */

const DIRECTIONS: Record<string, string> = {
  NORTH: "N", SOUTH: "S", EAST: "E", WEST: "W",
  NORTHEAST: "NE", NORTHWEST: "NW", SOUTHEAST: "SE", SOUTHWEST: "SW",
};

const SUFFIXES: Record<string, string> = {
  STREET: "ST", AVENUE: "AVE", AV: "AVE", ROAD: "RD", DRIVE: "DR", BOULEVARD: "BLVD",
  LANE: "LN", COURT: "CT", CIRCLE: "CIR", PLACE: "PL", PARKWAY: "PKWY", HIGHWAY: "HWY",
  TERRACE: "TER", TRAIL: "TRL", WAY: "WAY", SQUARE: "SQ", PLAZA: "PLZ",
};

const SUFFIX_SET = new Set(Object.values(SUFFIXES));
const DIRECTION_SET = new Set(Object.values(DIRECTIONS));

export type StreetKey = { number: string; words: string[] };

/** "21044 East Aquarius Ct, Suite 4" → { number: "21044", words: ["E","AQUARIUS","CT"] } */
export function streetKey(line1: string | null | undefined): StreetKey | null {
  const cleaned = String(line1 ?? "")
    .toUpperCase()
    .replace(/[.,#]/g, " ")
    // Unit designators and everything after them aren't part of the street.
    .replace(/\b(SUITE|STE|UNIT|APT|APARTMENT|BLDG|BUILDING|FL|FLOOR|RM|ROOM)\b.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
  const m = /^(\d+[A-Z]?)\s+(.+)$/.exec(cleaned);
  if (!m) return null;
  const words = m[2]
    .split(" ")
    .filter(Boolean)
    .map((w) => DIRECTIONS[w] ?? SUFFIXES[w] ?? w);
  return words.length ? { number: m[1], words } : null;
}

/** The street name with direction and suffix words dropped. */
const core = (k: StreetKey) => k.words.filter((w) => !DIRECTION_SET.has(w) && !SUFFIX_SET.has(w)).join(" ");

export function sameStreet(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = streetKey(a);
  const kb = streetKey(b);
  if (!ka || !kb || ka.number !== kb.number) return false;
  if (ka.words.join(" ") === kb.words.join(" ")) return true;
  const ca = core(ka);
  return !!ca && ca === core(kb);
}

export const zip5 = (z: string | null | undefined) => String(z ?? "").replace(/\D/g, "").slice(0, 5);
