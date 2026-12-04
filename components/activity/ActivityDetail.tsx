"use client";

import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, ExternalLink, History } from "lucide-react";
import { changedFields, fieldName as rawFieldName, showValue, thingOf, type ActivityRow } from "@/lib/activityLabels";

/**
 * The opened row of the Activity Log: one change, laid out to be read.
 *
 *   - a sentence saying who did what, when and how it was saved;
 *   - short values as a tidy "was → now" list;
 *   - long text (descriptions, notes, email copy) side by side, with the
 *     words that were removed and added marked;
 *   - ids of people shown as names, Yes/No for switches, lists as chips.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE_KEYS = /(^|_)(status|state|type|kind|role|access|priority|channel|source|scope|action|outcome|stage|frequency|unit)$/i;
const LONG = 90;
const SHOUT = /\b(qbo|upc|sku|url|id|sms|po|html|seo|faq)\b/gi;

/** Field names, with the short forms people know written the way they write them. */
const fieldName = (key: string) => rawFieldName(key).replace(SHOUT, (w) => w.toUpperCase());

/** Where a record can be opened, when we know. Deleted records have nowhere to go. */
function hrefFor(r: ActivityRow): string | null {
  if (r.action === "delete" || !r.record_id) return null;
  const part = [r.record_id, r.label ?? ""].find((v) => /^\d{3}-\d{2}-\d{2}/.test(v));
  switch (r.table_name) {
    case "tasks":
      return `/task-list/${r.record_id}`;
    case "sales_reps":
      return `/sales-team/${r.record_id}`;
    case "inventory_products":
    case "media_kit_products":
    case "media_kit_assets":
      return part ? `/products/${encodeURIComponent(part)}` : null;
    case "key_dates":
      return "/key-dates";
    case "email_templates":
      return "/templates";
    case "custom_reports":
      return "/reports";
    case "amazon_settlements":
      return "/accounting/amazon-payments";
    default:
      return null;
  }
}

const isEmpty = (v: unknown) => v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);

/** The text a value reads as (rich text loses its tags; dates are formatted). */
function plain(key: string, v: unknown, names: Map<string, string>): string {
  if (isEmpty(v)) return "";
  if (typeof v === "string") {
    if (UUID.test(v)) return names.get(v) ?? v;
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const d = new Date(v + "T12:00:00");
      if (!Number.isNaN(d.getTime())) return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    }
    if (CODE_KEYS.test(key) && /^[a-z0-9]+([_-][a-z0-9]+)*$/.test(v) && v.length < 40) {
      const words = v.replace(/[_-]/g, " ");
      return words.charAt(0).toUpperCase() + words.slice(1);
    }
  }
  return showValue(key, v);
}

const isLong = (key: string, v: unknown, names: Map<string, string>) =>
  typeof v === "string" ? plain(key, v, names).length > LONG || plain(key, v, names).includes("\n") : false;

/** Lists as chips, small objects as a key/value list, the rest as text. */
function Value({ k, v, names, tone }: { k: string; v: unknown; names: Map<string, string>; tone?: "was" | "now" }) {
  if (isEmpty(v)) return <span className="italic text-gray-400">Empty</span>;
  const text = clsx(tone === "was" ? "text-gray-500" : "text-gray-900");
  if (typeof v === "boolean") {
    return (
      <span className={clsx("inline-flex rounded-md px-1.5 py-0.5 text-xs font-medium", v ? "bg-emerald-50 text-emerald-700" : "bg-gray-100 text-gray-600")}>
        {v ? "Yes" : "No"}
      </span>
    );
  }
  if (Array.isArray(v) && v.every((x) => x === null || typeof x !== "object")) {
    return (
      <span className="flex flex-wrap gap-1">
        {v.map((x, i) => (
          <span key={i} className="rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-700">
            {plain(k, x, names) || "Empty"}
          </span>
        ))}
      </span>
    );
  }
  if (v && typeof v === "object") {
    const entries = Array.isArray(v) ? null : Object.entries(v as Record<string, unknown>);
    // A small, flat object reads better as a list than as code.
    if (entries && entries.length <= 12 && entries.every(([, x]) => x === null || typeof x !== "object")) {
      return (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
          {entries.map(([key, x]) => (
            <div key={key} className="contents">
              <dt className="text-gray-500">{fieldName(key)}</dt>
              <dd className={clsx("min-w-0 break-words", text)}>{plain(key, x, names) || <span className="italic text-gray-400">Empty</span>}</dd>
            </div>
          ))}
        </dl>
      );
    }
    return (
      <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md bg-gray-50 p-2 font-mono text-xs leading-relaxed text-gray-700">
        {JSON.stringify(v, null, 2)}
      </pre>
    );
  }
  return <span className={clsx("whitespace-pre-wrap break-words", text)}>{plain(k, v, names)}</span>;
}

/* ── Word-by-word comparison of two texts ── */

type Piece = { text: string; kind: "same" | "gone" | "new" };

/** Longest-common-subsequence diff over words; null when the texts are too long to compare cheaply. */
function wordDiff(a: string, b: string): { was: Piece[]; now: Piece[] } | null {
  const A = a.split(/(\s+)/).filter(Boolean);
  const B = b.split(/(\s+)/).filter(Boolean);
  if (A.length * B.length > 1_200_000) return null;
  const n = A.length;
  const m = B.length;
  const lcs: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) lcs[i][j] = A[i] === B[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  }
  const was: Piece[] = [];
  const now: Piece[] = [];
  const push = (list: Piece[], text: string, kind: Piece["kind"]) => {
    const last = list[list.length - 1];
    if (last && last.kind === kind) last.text += text;
    else list.push({ text, kind });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (A[i] === B[j]) {
      push(was, A[i], "same");
      push(now, B[j], "same");
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) push(was, A[i++], "gone");
    else push(now, B[j++], "new");
  }
  while (i < n) push(was, A[i++], "gone");
  while (j < m) push(now, B[j++], "new");
  return { was, now };
}

function Pieces({ pieces }: { pieces: Piece[] }) {
  return (
    <>
      {pieces.map((p, i) =>
        p.kind === "same" ? (
          <span key={i}>{p.text}</span>
        ) : (
          <span
            key={i}
            className={clsx("rounded-sm", p.kind === "gone" ? "bg-red-100 text-red-800 line-through decoration-red-400/70" : "bg-emerald-100 text-emerald-900")}
          >
            {p.text}
          </span>
        ),
      )}
    </>
  );
}

/** One long text field: before and after side by side, differences marked. */
function LongChange({ k, was, now, names, action }: { k: string; was: unknown; now: unknown; names: Map<string, string>; action: ActivityRow["action"] }) {
  const a = plain(k, was, names);
  const b = plain(k, now, names);
  const both = action === "update";
  const diff = both && a && b ? wordDiff(a, b) : null;
  // Rich text can change its tags and nothing a reader would see.
  const formattingOnly = both && a === b && was !== now;
  const pane = "max-h-72 overflow-y-auto whitespace-pre-wrap break-words px-4 py-3 text-sm leading-relaxed";
  return (
    <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-2">
        <span className="text-sm font-semibold text-gray-900">{fieldName(k)}</span>
        {formattingOnly && <span className="rounded-md bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">Only the formatting changed; the words are the same</span>}
      </div>
      {formattingOnly || !both ? (
        <div className={clsx(pane, action === "delete" ? "text-gray-600" : "text-gray-900")}>{both ? b : action === "insert" ? b : a}</div>
      ) : (
        <div className="grid divide-y divide-gray-100 md:grid-cols-2 md:divide-x md:divide-y-0">
          <div>
            <div className="px-4 pt-2.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">Before</div>
            <div className={clsx(pane, "pt-1 text-gray-600")}>{a ? diff ? <Pieces pieces={diff.was} /> : a : <span className="italic text-gray-400">Empty</span>}</div>
          </div>
          <div>
            <div className="px-4 pt-2.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">After</div>
            <div className={clsx(pane, "pt-1 text-gray-900")}>{b ? diff ? <Pieces pieces={diff.now} /> : b : <span className="italic text-gray-400">Empty</span>}</div>
          </div>
        </div>
      )}
    </div>
  );
}

const VERB = { insert: "added", update: "changed", delete: "deleted" } as const;

export default function ActivityDetail({
  row,
  people,
  onRecord,
}: {
  row: ActivityRow;
  /** Team members, so an id stored in a field can be shown as a name. */
  people: { id: string; name: string }[];
  onRecord: () => void;
}) {
  const names = new Map(people.map((p) => [p.id, p.name]));
  const fields = changedFields(row);
  const long = fields.filter(([k, was, now]) => isLong(k, was, names) || isLong(k, now, names));
  const short = fields.filter((f) => !long.includes(f));
  const thing = thingOf(row.table_name);
  const name = row.label || row.record_id || "";
  const href = hrefFor(row);
  const count = fields.length;

  return (
    <div className="border-l-2 border-gray-900 bg-gray-50/80 px-5 py-4 md:px-6">
      {/* What happened, in a sentence */}
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <p className="text-[15px] leading-snug text-gray-900">
            <span className="font-semibold">{row.actor_name || "Someone"}</span> {VERB[row.action]}{" "}
            {row.action === "update" ? (
              <>
                {count} {count === 1 ? "thing" : "things"} on the {thing}
              </>
            ) : (
              <>the {thing}</>
            )}
            {name ? (
              <>
                {" "}
                <span className="font-semibold">{name}</span>
              </>
            ) : null}
            .
          </p>
          <p className="mt-0.5 text-xs text-gray-500">
            {new Date(row.at).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}
            {" · "}
            {row.via === "browser" ? "Saved from the page" : "Saved through FMG's server"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {href && (
            <Link
              href={href}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-100"
            >
              <ExternalLink size={13} /> Open the {thing}
            </Link>
          )}
          {row.record_id && (
            <button
              type="button"
              onClick={onRecord}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-medium text-gray-700 transition hover:bg-gray-100"
            >
              <History size={13} /> Its full history
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 space-y-3">
        {count === 0 && <p className="text-sm text-gray-500">No field values were kept for this change.</p>}

        {short.length > 0 &&
          (row.action === "update" ? (
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
              <div className="hidden grid-cols-[minmax(140px,220px)_1fr_auto_1fr] gap-x-4 border-b border-gray-100 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400 md:grid">
                <span>Field</span>
                <span>Before</span>
                <span className="w-4" />
                <span>After</span>
              </div>
              <ul className="divide-y divide-gray-100">
                {short.map(([k, was, now]) => (
                  <li key={k} className="grid items-start gap-x-4 gap-y-1 px-4 py-2.5 text-sm md:grid-cols-[minmax(140px,220px)_1fr_auto_1fr]">
                    <span className="font-medium text-gray-700">{fieldName(k)}</span>
                    <span className="min-w-0">
                      <span className="mr-2 text-xs text-gray-400 md:hidden">Was</span>
                      <Value k={k} v={was} names={names} tone="was" />
                    </span>
                    <ArrowRight size={14} className="mt-1 hidden w-4 text-gray-300 md:block" />
                    <span className="min-w-0 font-medium">
                      <span className="mr-2 text-xs font-normal text-gray-400 md:hidden">Now</span>
                      <Value k={k} v={now} names={names} tone="now" />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div className="rounded-xl border border-gray-200 bg-white px-4 py-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                {row.action === "insert" ? "Added with" : "What it held"}
              </div>
              <dl className="grid gap-x-8 gap-y-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {short.map(([k, was, now]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-xs text-gray-500">{fieldName(k)}</dt>
                    <dd className="mt-0.5 text-sm">
                      <Value k={k} v={row.action === "insert" ? now : was} names={names} tone={row.action === "insert" ? "now" : "was"} />
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}

        {long.map(([k, was, now]) => (
          <LongChange key={k} k={k} was={was} now={now} names={names} action={row.action} />
        ))}
      </div>
    </div>
  );
}
