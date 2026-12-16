/**
 * Mass import, the part with no database in it: read a table out of a file,
 * work out which column is which field, match each line to a record, and say
 * what would change. Pure functions, so they are tested without a server
 * (lib/__tests__/importEngine.test.ts).
 *
 * Rules that protect the data:
 *  - A blank cell never erases what's on file.
 *  - A line only changes a record it matched for certain. A near-miss is
 *    "unsure" and waits for a person to decide.
 *  - Only the fields an import type lists can change.
 */

export type ImportKind = "reps" | "products" | "accounts" | "key_dates" | "new_products";

/** monthday = a day of the year, kept as "Jan 12". yesno = "yes" / "no". longtext keeps its line breaks. */
export type FieldType = "text" | "longtext" | "number" | "state" | "zip" | "email" | "monthday" | "yesno";

export type FieldDef = {
  key: string;
  /** Column heading in the review file, and what Sage calls it. */
  label: string;
  /** Other headings people use for it, lowercase. */
  aliases: string[];
  type?: FieldType;
  /** The only values allowed; a cell is matched to one ignoring case. */
  options?: readonly string[];
  /** Other ways people write an option, letters and digits only: naturalinspirations → NI. */
  synonyms?: Record<string, string>;
  /** Used to find the record, never written (a product's part number, its name). */
  matchOnly?: true;
  /** Says how to make the record ("Copy from"); not a detail of the record itself. */
  control?: true;
};

/** A record already in the app. */
export type ExistingRecord = {
  id: string;
  /** What a person calls it: "Tana Erickson", "Lavender Hand Cream 4oz". */
  label: string;
  /** A second line to tell lookalikes apart: the agency, the part number. */
  sub?: string;
  values: Record<string, string>;
};

export type RowStatus = "change" | "create" | "same" | "unsure" | "unmatched" | "skip";

export type ImportRow = {
  /** Line number in the file, counting the first line under the headings as 1. */
  row: number;
  status: RowStatus;
  /** The matched record, when there is one. */
  id: string | null;
  label: string;
  /** field → what's on file now and what the file says. Only real differences. */
  changes: Record<string, { from: string; to: string }>;
  /** For a new record: every value the file gave. */
  values?: Record<string, string>;
  notes: string[];
  /** Near-misses, for a person to choose from. */
  candidates?: { id: string; label: string; sub?: string }[];
  /** Filled in when the import is applied, for undo. */
  applied?: { before: Record<string, string>; created_id?: string };
  /**
   * The whole record as it was in the database just before this import
   * touched it (table name -> every column), saved before anything is
   * written. Undo doesn't need it; it's the safety copy.
   */
  backup?: RecordBackup;
  /** What a restore from the backup overwrote, saved before it wrote. */
  replaced?: RecordBackup;
};

export type RecordBackup = Record<string, Record<string, unknown>>;

export type Decision = { row: number; record_id?: string; action?: "new" | "skip" };

export type Counts = Record<RowStatus, number>;

export type ParsedTable = { columns: string[]; rows: string[][] };

/* ------------------------------------------------------------------ */
/* Reading the table                                                  */
/* ------------------------------------------------------------------ */

/** Split delimited text (comma or tab, quoted cells, quotes doubled) into cells. */
export function parseDelimited(text: string): string[][] {
  const body = text.replace(/^﻿/, "");
  const firstLine = body.slice(0, body.search(/\r?\n|$/) || body.length);
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  const commas = (firstLine.match(/,/g) ?? []).length;
  const sep = tabs > commas ? "\t" : ",";
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quoted) {
      if (c === '"') {
        if (body[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && body[i + 1] === "\n") i++;
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    out.push(row);
  }
  return out.map((r) => r.map((v) => v.trim()));
}

/**
 * Headings + lines. The heading row is the first row with at least two filled
 * cells, so a title line above the table ("Rep roster 2026") is stepped over.
 */
export function parseTable(text: string): ParsedTable {
  const all = parseDelimited(text).filter((r) => r.some((v) => v !== ""));
  if (!all.length) return { columns: [], rows: [] };
  let head = all.findIndex((r) => r.filter((v) => v !== "").length >= 2);
  if (head < 0) head = 0;
  const columns = all[head].map((c, i) => c || `Column ${i + 1}`);
  const rows = all.slice(head + 1).map((r) => columns.map((_, i) => r[i] ?? ""));
  return { columns, rows };
}

/* ------------------------------------------------------------------ */
/* Which column is which field                                        */
/* ------------------------------------------------------------------ */

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");

/* Columns of our own review file, so a corrected copy can be sent straight back. */
export const REVIEW_ROW = "Row";
export const REVIEW_APPLY = "Apply?";
export const REVIEW_STATUS = "What will happen";
export const REVIEW_RECORD = "Record";
export const REVIEW_ID = "Record ID";
export const REVIEW_NOTE = "Notes";
const REVIEW_IGNORE = new Set([REVIEW_ROW, REVIEW_STATUS, REVIEW_RECORD, REVIEW_NOTE].map(squash));

/** Special meanings a column can have besides a field. */
export const COL_ID = "@id";
export const COL_APPLY = "@apply";

/**
 * Guess each column's field from its heading. Returns column → field key (or
 * COL_ID / COL_APPLY); columns it can't place are left out and reported.
 */
export function autoMap(columns: string[], fields: FieldDef[]): { mapping: Record<string, string>; unmapped: string[] } {
  const mapping: Record<string, string> = {};
  const unmapped: string[] = [];
  const taken = new Set<string>();
  for (const col of columns) {
    const raw = col.trim();
    if (/\(current\)\s*$/i.test(raw)) continue; // review file: what was on file
    const name = squash(raw.replace(/\(new\)\s*$/i, ""));
    if (!name || REVIEW_IGNORE.has(name)) continue;
    if (name === squash(REVIEW_ID)) {
      mapping[col] = COL_ID;
      continue;
    }
    if (name === squash(REVIEW_APPLY)) {
      mapping[col] = COL_APPLY;
      continue;
    }
    const hit = fields.find(
      (f) => !taken.has(f.key) && (squash(f.label) === name || squash(f.key) === name || f.aliases.some((a) => squash(a) === name)),
    );
    if (hit) {
      mapping[col] = hit.key;
      taken.add(hit.key);
    } else if (!/^column\d+$/.test(name)) unmapped.push(col);
  }
  return { mapping, unmapped };
}

/* ------------------------------------------------------------------ */
/* Cleaning values                                                    */
/* ------------------------------------------------------------------ */

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/** A cell as it should be stored, or a note saying why it can't be used. */
export function cleanValue(raw: string, field: FieldDef): { value: string; note?: string } | { skip: string } {
  const v = tidy(raw);
  if (v === "" || v === "?") return { value: "" };
  if (field.options) {
    const known = field.synonyms?.[squash(v)];
    if (known) return { value: known };
    const hit = field.options.find((o) => squash(o) === squash(v)) ?? field.options.find((o) => squash(o) === squash(v).replace(/s$/, ""));
    return hit ? { value: hit } : { skip: `${field.label} "${v}" isn't one of ${field.options.join(", ")}, so it was left alone.` };
  }
  switch (field.type) {
    case "monthday": {
      const d = parseMonthDay(v);
      if (!d) return { skip: `${field.label} "${v}" isn't a date I can read, so it was left alone.` };
      return { value: monthDayText(d.month, d.day) };
    }
    case "yesno": {
      if (/^(y|yes|true|x|1|confirmed|final)$/i.test(v)) return { value: "yes" };
      if (/^(n|no|false|0|tbd|tentative|placeholder)$/i.test(v)) return { value: "no" };
      return { skip: `${field.label} "${v}" should be yes or no, so it was left alone.` };
    }
    case "number": {
      const n = Number(v.replace(/[$,]/g, "").replace(/\s*(oz|lb|lbs)\.?$/i, ""));
      if (!Number.isFinite(n)) return { skip: `${field.label} "${v}" isn't a number, so it was left alone.` };
      return { value: String(n) };
    }
    case "state": {
      const s = v.toUpperCase().replace(/\./g, "");
      if (!/^[A-Z]{2}$/.test(s)) return { value: v, note: `${field.label} "${v}" isn't a two-letter state.` };
      return { value: s };
    }
    case "zip": {
      // Excel drops the leading zero from New England zips.
      if (/^\d{4}$/.test(v)) return { value: `0${v}`, note: `Zip ${v} was missing its leading zero; it will be saved as 0${v}.` };
      if (/^\d{8}$/.test(v)) return { value: `0${v.slice(0, 4)}-${v.slice(4)}` };
      return { value: v };
    }
    case "email":
      return /^\S+@\S+\.\S+$/.test(v) ? { value: v.toLowerCase() } : { value: v.toLowerCase(), note: `"${v}" doesn't look like an email address.` };
    case "longtext":
      return { value: raw.replace(/\r\n?/g, "\n").trim() };
    default:
      return { value: v };
  }
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Jan 12" — how a day of the year is written everywhere in an import. */
export const monthDayText = (month: number, day: number) => `${MONTHS[month - 1]} ${day}`;

/**
 * A day of the year from however it was typed: 2027-01-12, 1/12, 1/12/27,
 * Jan 12, January 12 2027, 12 Jan. A year is read and dropped.
 */
export function parseMonthDay(raw: string): { month: number; day: number } | null {
  const v = raw.trim().toLowerCase().replace(/(\d)(st|nd|rd|th)\b/g, "$1").replace(/,/g, " ");
  let month = 0;
  let day = 0;
  let m: RegExpMatchArray | null;
  if ((m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) [month, day] = [Number(m[2]), Number(m[3])];
  else if ((m = v.match(/^(\d{1,2})[/.-](\d{1,2})(?:[/.-]\d{2,4})?$/))) [month, day] = [Number(m[1]), Number(m[2])];
  else {
    const word = v.match(/[a-z]{3,}/)?.[0] ?? "";
    month = MONTHS.findIndex((n) => word.startsWith(n.toLowerCase())) + 1;
    // The day is the first number that could be one; a four-digit year is skipped.
    const nums = (v.match(/\d+/g) ?? []).map(Number).filter((n) => n >= 1 && n <= 31);
    day = nums[0] ?? 0;
  }
  if (month < 1 || month > 12 || day < 1) return null;
  if (day > new Date(Date.UTC(2028, month, 0)).getUTCDate()) return null;
  return { month, day };
}

/** Are these the same for practical purposes? (Case and spacing; numbers by value.) */
export function sameValue(a: string, b: string, field: FieldDef): boolean {
  if (field.type === "number") {
    if (a.trim() === "" || b.trim() === "") return a.trim() === b.trim();
    return Number(a) === Number(b);
  }
  if (field.type === "email" || field.type === "state") return tidy(a).toLowerCase() === tidy(b).toLowerCase();
  return tidy(a) === tidy(b);
}

/* ------------------------------------------------------------------ */
/* Matching and comparing                                             */
/* ------------------------------------------------------------------ */

const matchKey = (s: string) =>
  s
    .toLowerCase()
    // "Valentine's" and "Valentines" are the same word.
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * A type's own checks on one line, after its record was found (null = new):
 * turn the line down with a reason, or say what the values should be.
 */
export type Refine = (given: Record<string, string>, rec: ExistingRecord | null) => { refuse: string } | { refuse?: undefined; values: Record<string, string>; notes: string[] };

export type PlanInput = {
  table: ParsedTable;
  /** column → field key, COL_ID or COL_APPLY. */
  mapping: Record<string, string>;
  fields: FieldDef[];
  existing: ExistingRecord[];
  /** Fields to find the record by, most trusted first (e.g. name, then email). */
  matchBy: string[];
  /** May a line with no match become a new record? Needs this field filled. */
  createNeeds?: string;
  /** Other fields a new record can't be made without (a key date's date). */
  createRequires?: string[];
  /**
   * Changes that follow from what the file says: typing a real date onto a
   * placeholder key date also marks it confirmed. Given the line's values and
   * the matched record (null for a new one); may set a field to "".
   */
  implied?: (given: Record<string, string>, rec: ExistingRecord | null) => Record<string, string>;
  refine?: Refine;
  /** Match on the key only: a line it doesn't find is new, never "maybe this one". */
  exactOnly?: boolean;
  decisions?: Decision[];
  /** A word for the record in notes: "rep", "product". */
  noun: string;
};

export function planImport(input: PlanInput): { rows: ImportRow[]; counts: Counts } {
  const { table, mapping, fields, existing, matchBy, createNeeds, noun } = input;
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const colIndex = new Map(table.columns.map((c, i) => [c, i]));
  const decisions = new Map((input.decisions ?? []).map((d) => [d.row, d]));
  const byId = new Map(existing.map((r) => [r.id, r]));

  // field → normalized value → records
  const index = new Map<string, Map<string, ExistingRecord[]>>();
  for (const key of matchBy) {
    const m = new Map<string, ExistingRecord[]>();
    for (const rec of existing) {
      const k = matchKey(key === "@label" ? rec.label : (rec.values[key] ?? ""));
      if (!k) continue;
      m.set(k, [...(m.get(k) ?? []), rec]);
    }
    index.set(key, m);
  }

  const rows: ImportRow[] = [];
  const claimed = new Map<string, number>();

  table.rows.forEach((cells, i) => {
    const rowNo = i + 1;
    const notes: string[] = [];
    let given: Record<string, string> = {};
    let idCell = "";
    let applyCell = "";
    for (const [col, target] of Object.entries(mapping)) {
      const at = colIndex.get(col);
      if (at === undefined) continue;
      const raw = cells[at] ?? "";
      if (target === COL_ID) idCell = raw.trim();
      else if (target === COL_APPLY) applyCell = raw.trim().toLowerCase();
      else {
        const field = byKey.get(target);
        if (!field) continue;
        const cleaned = cleanValue(raw, field);
        if ("skip" in cleaned) notes.push(cleaned.skip);
        else if (cleaned.value !== "") {
          given[target] = cleaned.value;
          if (cleaned.note) notes.push(cleaned.note);
        }
      }
    }

    const nameFor = () => given[createNeeds ?? matchBy[0]] ?? Object.values(given)[0] ?? `Line ${rowNo}`;
    const decision = decisions.get(rowNo);

    if (!Object.keys(given).length && !idCell) return; // an empty line
    if (decision?.action === "skip" || ["no", "n", "skip", "false"].includes(applyCell)) {
      rows.push({ row: rowNo, status: "skip", id: null, label: nameFor(), changes: {}, notes: ["Skipped, as asked."] });
      return;
    }

    /* Find the record: a person's decision, the review file's Record ID, then
       each match field in turn. Only an exact, single hit counts. */
    let rec: ExistingRecord | null = null;
    let candidates: ExistingRecord[] = [];
    const forceNew = decision?.action === "new";
    if (decision?.record_id) rec = byId.get(decision.record_id) ?? null;
    if (!rec && !forceNew && idCell) rec = byId.get(idCell) ?? null;
    if (!rec && !forceNew) {
      for (const key of matchBy) {
        const v = matchKey(key === "@label" ? (given[createNeeds ?? ""] ?? "") : (given[key] ?? ""));
        if (!v) continue;
        const hits = index.get(key)?.get(v) ?? [];
        if (hits.length === 1) {
          rec = hits[0];
          break;
        }
        if (hits.length > 1) {
          candidates = hits;
          notes.push(`More than one ${noun} matches "${given[key] ?? v}".`);
          break;
        }
      }
    }
    if (!rec && !candidates.length && !forceNew && !input.exactOnly) candidates = nearMisses(given, matchBy, createNeeds, existing);

    if (input.refine && !candidates.length) {
      const out = input.refine(given, rec);
      if (out.refuse !== undefined) {
        rows.push({ row: rowNo, status: "unmatched", id: null, label: rec?.sub ?? nameFor(), changes: {}, notes: [...notes, out.refuse] });
        return;
      }
      given = out.values;
      notes.push(...out.notes);
    }

    if (!rec) {
      if (candidates.length) {
        rows.push({
          row: rowNo,
          status: "unsure",
          id: null,
          label: nameFor(),
          changes: {},
          values: given,
          notes: notes.length ? notes : [`No exact match. It may be one of the ${noun}s listed, or a new one.`],
          candidates: candidates.slice(0, 4).map((c) => ({ id: c.id, label: c.label, sub: c.sub })),
        });
        return;
      }
      const writable = Object.fromEntries(Object.entries(given).filter(([k]) => !byKey.get(k)?.matchOnly));
      const lacking = (input.createRequires ?? []).filter((k) => !given[k]).map((k) => byKey.get(k)?.label.toLowerCase() ?? k);
      if (createNeeds && given[createNeeds] && lacking.length) {
        rows.push({
          row: rowNo,
          status: "unmatched",
          id: null,
          label: given[createNeeds],
          changes: {},
          notes: [...notes, `No ${noun} matches this line, and it can't be added as new without a ${lacking.join(" and ")}.`],
        });
      } else if (createNeeds && given[createNeeds]) {
        const values = { ...writable, ...(input.implied?.(given, null) ?? {}) };
        rows.push({ row: rowNo, status: "create", id: null, label: given[createNeeds], changes: {}, values, notes });
      } else {
        rows.push({
          row: rowNo,
          status: "unmatched",
          id: null,
          label: nameFor(),
          changes: {},
          notes: [...notes, createNeeds ? `No ${noun} matches this line and it has no ${byKey.get(createNeeds)?.label.toLowerCase() ?? "name"}.` : `No ${noun} matches this line.`],
        });
      }
      return;
    }

    const earlier = claimed.get(rec.id);
    if (earlier !== undefined) notes.push(`Line ${earlier} is for the same ${noun}. The later line wins.`);
    claimed.set(rec.id, rowNo);

    const changes: ImportRow["changes"] = {};
    for (const [key, to] of Object.entries(given)) {
      const field = byKey.get(key);
      if (!field || field.matchOnly) continue;
      const from = rec.values[key] ?? "";
      // A field the record is found by ("tana ERICKSON" found Tana Erickson)
      // isn't rewritten just because the file's capitals or spacing differ.
      if (matchBy.includes(key) && from && matchKey(from) === matchKey(to)) continue;
      if (!sameValue(from, to, field)) changes[key] = { from, to };
    }
    if (input.implied) {
      for (const [key, to] of Object.entries(input.implied(given, rec))) {
        const field = byKey.get(key);
        const from = rec.values[key] ?? "";
        if (field && !(key in given) && !sameValue(from, to, field)) changes[key] = { from, to };
      }
    }
    rows.push({
      row: rowNo,
      status: Object.keys(changes).length ? "change" : "same",
      id: rec.id,
      label: rec.label,
      changes,
      notes,
    });
  });

  return { rows, counts: countRows(rows) };
}

export function countRows(rows: ImportRow[]): Counts {
  const counts: Counts = { change: 0, create: 0, same: 0, unsure: 0, unmatched: 0, skip: 0 };
  for (const r of rows) counts[r.status]++;
  return counts;
}

/** Records that share a real word with the line's name: "Jill Rowly" → Jill Rowley, Jill Hauch. */
function nearMisses(given: Record<string, string>, matchBy: string[], createNeeds: string | undefined, existing: ExistingRecord[]): ExistingRecord[] {
  const text = matchKey(given[createNeeds ?? ""] ?? given[matchBy.find((k) => given[k]) ?? ""] ?? "");
  const words = text.split(" ").filter((w) => w.length >= 3);
  if (!words.length) return [];
  const scored = existing
    .map((rec) => {
      const have = matchKey(rec.label).split(" ");
      let score = 0;
      for (const w of words) {
        if (have.includes(w)) score += 2;
        else if (have.some((h) => h.length >= 4 && w.length >= 4 && (h.startsWith(w.slice(0, 4)) || editDistance(h, w) <= 1))) score += 1;
      }
      return { rec, score };
    })
    .filter((s) => s.score >= Math.min(2, words.length * 2) || (words.length > 1 && s.score >= 3));
  scored.sort((a, b) => b.score - a.score || a.rec.label.localeCompare(b.rec.label));
  return scored.slice(0, 4).map((s) => s.rec);
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let last = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, last + (a[i - 1] === b[j - 1] ? 0 : 1));
      last = keep;
    }
  }
  return prev[b.length];
}

/* ------------------------------------------------------------------ */
/* The review file                                                    */
/* ------------------------------------------------------------------ */

const STATUS_WORDS: Record<RowStatus, string> = {
  change: "Will change",
  create: "Will be added as new",
  same: "No change",
  unsure: "Needs your decision",
  unmatched: "Not matched, nothing will happen",
  skip: "Skipped",
};

/**
 * The review spreadsheet as rows of cells: for every field the file touched,
 * what's on file next to what the file says. Sending a corrected copy back to
 * Sage works: "(new)" columns are read as the values, Record ID as the match,
 * and "No" under Apply? skips a line.
 */
export function reviewSheet(rows: ImportRow[], fields: FieldDef[], existing: ExistingRecord[]): string[][] {
  const used = fields.filter((f) => !f.matchOnly && rows.some((r) => f.key in r.changes || (r.values && f.key in r.values)));
  const byId = new Map(existing.map((r) => [r.id, r]));
  const head = [REVIEW_ROW, REVIEW_APPLY, REVIEW_STATUS, REVIEW_RECORD, REVIEW_ID, ...used.flatMap((f) => [`${f.label} (current)`, `${f.label} (new)`]), REVIEW_NOTE];
  const body = rows.map((r) => {
    const rec = r.id ? byId.get(r.id) : undefined;
    const notes = [...r.notes];
    if (r.candidates?.length) notes.push(`Could be: ${r.candidates.map((c) => `${c.label}${c.sub ? ` (${c.sub})` : ""} [${c.id}]`).join("; ")}. Put the right one's id under Record ID, or leave blank.`);
    return [
      String(r.row),
      r.status === "change" || r.status === "create" ? "Yes" : r.status === "skip" ? "No" : "",
      STATUS_WORDS[r.status],
      r.label,
      r.id ?? "",
      ...used.flatMap((f) => [rec?.values[f.key] ?? "", r.changes[f.key]?.to ?? r.values?.[f.key] ?? ""]),
      notes.join(" "),
    ];
  });
  return [head, ...body];
}

/** "61 rep changes, 4 new reps". */
export function describeCounts(counts: Counts, noun: string): string {
  const parts: string[] = [];
  if (counts.change) parts.push(`${counts.change} ${noun}${counts.change === 1 ? "" : "s"} to change`);
  if (counts.create) parts.push(`${counts.create} new ${noun}${counts.create === 1 ? "" : "s"}`);
  if (!parts.length) parts.push("nothing to change");
  return parts.join(", ");
}
