"use client";

import { useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { Check, Download, FileSpreadsheet, Loader2, Search, ThumbsDown, ThumbsUp, X } from "lucide-react";
import SlideOver from "@/components/ui/SlideOver";
import PageMeta from "@/components/PageMeta";
import { groupChats, openingQuestion } from "@/lib/assistant/sageChats";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { FilterSelect } from "@/components/listPage";

/**
 * Sage Usage (owner / admin): every question the team asked Sage, newest
 * first, with who asked, where they were, what Sage did and how it ended.
 * The point is to find where Sage falls short, so the default questions to
 * read are the ones under "Needs a look".
 *
 * Reads /api/help/usage. Click a question to open the whole chat it was part
 * of, with Sage's answers (kept from the day that was switched on; earlier
 * questions have no answer to show).
 *
 * A workbook Sage made (its Download button in the chat) shows under the
 * question and in the chat, and can be opened from here.
 */

export type Row = {
  id: string;
  created_at: string;
  user_name: string | null;
  role: string | null;
  pathname: string | null;
  page_title: string | null;
  question: string;
  turn: number;
  /** The chat it was asked in (null before whole chats were kept). */
  chat_id?: string | null;
  tools_used: string;
  tool_count: number;
  tool_error_count: number;
  action_count: number;
  outcome: "answered" | "could_not_help" | "error";
  duration_seconds: number;
  rating: 1 | -1 | null;
  /** Set when an owner or admin marked a fell-short question as dealt with. */
  resolved_at?: string | null;
  /** The workbooks Sage made in this answer (kept from the day that was switched on). */
  files?: { label: string; filename: string }[];
  /** What the question cost in AI usage, in dollars (kept from December 8, 2026; null before). */
  cost_usd?: number | string | null;
  /** An estimate for a question with no real cost (worked out when the log is read, never saved). */
  cost_est?: number | null;
};

/** One question of a chat, with what Sage said back. */
type Turn = Row & { answer: string | null };

const PERIODS = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
  { days: 365, label: "Last 12 months" },
];

type Show = "all" | "attention" | "resolved" | "files" | "answered" | "could_not_help" | "error" | "up" | "down";
const SHOW: { value: Show; label: string }[] = [
  { value: "all", label: "Every question" },
  { value: "attention", label: "Needs a look" },
  { value: "resolved", label: "Resolved" },
  { value: "files", label: "Made a workbook" },
  { value: "could_not_help", label: "Sage couldn't help" },
  { value: "error", label: "Something broke" },
  { value: "down", label: "Marked not helpful" },
  { value: "up", label: "Marked helpful" },
  { value: "answered", label: "Answered" },
];

/** Sage's internal action names, in plain words. */
const TOOL_WORDS: Record<string, string> = {
  query_data: "Looked up data",
  export_report: "Made a spreadsheet",
  create_report: "Built a report",
  update_report: "Changed a report",
  find_reports: "Found a report",
  create_task: "Added a task",
  update_task: "Updated a task",
  create_email_template: "Drafted an email",
  create_email_sequence: "Drafted an email series",
  update_email_template: "Changed an email",
  find_images: "Searched images",
  create_social_post: "Drafted a social post",
  create_blog_post: "Drafted a blog post",
  propose_publishing: "Offered to schedule a post",
  discount_product_options: "Checked the catalog",
  create_discount_code: "Created a discount code",
  update_discount_code: "Changed a discount code",
  get_product_copy: "Read a product's copy",
  draft_product_copy: "Prepared product copy for review",
  update_product_copy: "Changed a product's copy",
  set_fragrance_notes: "Set a product's fragrance notes",
  check_email_connection: "Checked their Outlook connection",
  report_problem: "Sent a problem to Blake",
  get_inventory: "Checked inventory",
  sales_summary: "Pulled sales numbers",
  customer_lookup: "Looked up a customer",
  list_sales_reps: "Checked the rep directory",
  get_key_dates: "Checked key dates",
  marketing_plan_context: "Gathered marketing facts",
  get_marketing_plan: "Read the marketing plan",
  save_marketing_plan: "Saved a marketing plan",
  update_plan_items: "Updated the marketing plan",
  inventory_journal: "Worked out the inventory journal",
  purchasing_plan: "Built a purchasing plan",
  recipe_lookup: "Looked up a recipe",
  set_ordering_rule: "Saved an ordering rule",
  import_amazon_settlement: "Imported an Amazon settlement",
  investigate_amazon_fishbowl: "Checked Amazon against Fishbowl",
  site_inventory: "Checked stock on the sites",
  recall_conversations: "Looked through past chats",
  read_guide: "Read the guide",
  create_email_automation: "Built an automation",
  import_ar_aging: "Added an A/R report",
};

function whatSageDid(r: Row): string {
  const names = r.tools_used.split(",").map((t) => t.trim()).filter(Boolean);
  if (!names.length) return "Answered from the user guide";
  const words = [...new Set(names.map((n) => TOOL_WORDS[n] ?? n.replace(/_/g, " ")))];
  return words.join(", ");
}

/** Sage fell short on this one (whether or not someone has dealt with it since). */
export const fellShort = (r: Row) => r.outcome !== "answered" || r.rating === -1 || r.tool_error_count > 0;
/** Fell short and nobody has marked it resolved yet. */
export const needsLook = (r: Row) => fellShort(r) && !r.resolved_at;

/** Mark a question resolved, or put it back. Returns the saved time (null when put back). */
export async function saveResolved(id: string, resolved: boolean): Promise<string | null> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch("/api/help/usage", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
    body: JSON.stringify({ id, resolved }),
  });
  const json = (await res.json().catch(() => null)) as { resolved_at?: string | null; error?: string } | null;
  if (!res.ok || !json) throw new Error(json?.error ?? "That didn't save. Please try again.");
  return json.resolved_at ?? null;
}

/** Fetch one of a question's workbooks and save it. It is rebuilt now, as the person clicking. */
async function openWorkbook(id: string, n: number, filename: string): Promise<void> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  const res = await fetch("/api/help/usage?file=" + encodeURIComponent(id) + "&n=" + n, {
    cache: "no-store",
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  if (!res.ok) {
    const json = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(json?.error ?? "That workbook couldn't be built. Please try again.");
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The workbooks Sage made in one answer, each a button that downloads it. */
export function Workbooks({ row, className }: { row: Pick<Row, "id" | "files">; className?: string }) {
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!row.files?.length) return null;
  return (
    <div className={clsx("flex flex-col items-start gap-1", className)}>
      {row.files.map((f, n) => (
        <button
          key={n}
          type="button"
          disabled={busy !== null}
          title={"Download " + f.filename}
          onClick={async (e) => {
            e.stopPropagation();
            setBusy(n);
            setError(null);
            try {
              await openWorkbook(row.id, n, f.filename);
            } catch (err) {
              setError(err instanceof Error ? err.message : "That workbook couldn't be built. Please try again.");
            } finally {
              setBusy(null);
            }
          }}
          className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2 py-1 text-left text-xs font-medium text-gray-800 transition hover:bg-gray-50 disabled:opacity-60"
        >
          {busy === n ? <Loader2 size={13} className="shrink-0 animate-spin" /> : <FileSpreadsheet size={13} className="shrink-0 text-emerald-700" />}
          <span className="truncate">{f.filename}</span>
        </button>
      ))}
      {error && <div className="text-xs text-red-700">{error}</div>}
    </div>
  );
}

export function when(iso: string): string {
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** A question's cost as a number, or null when it wasn't kept. */
export const costOf = (r: Pick<Row, "cost_usd">): number | null =>
  r.cost_usd === null || r.cost_usd === undefined || !Number.isFinite(Number(r.cost_usd)) ? null : Number(r.cost_usd);

/** Dollars, with the cents a single question needs: $1.24, $0.03, and under a cent as "<$0.01". */
export function money(n: number): string {
  if (n > 0 && n < 0.01) return "<$0.01";
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** The estimate for a question that has no real cost, or null. */
export const estOf = (r: Pick<Row, "cost_usd" | "cost_est">): number | null =>
  costOf(r) === null && typeof r.cost_est === "number" && Number.isFinite(r.cost_est) ? r.cost_est : null;

const EST_TITLE =
  "An estimate. This question was asked before real costs were kept, so its cost is worked out from the steps Sage ran, the length of the answer and how recently Sage had been used.";

/** A question's cost: the real one, or the estimate with a ~ in front, or a dash. */
function Cost({ row }: { row: Pick<Row, "cost_usd" | "cost_est"> }) {
  const real = costOf(row);
  if (real !== null) return <>{money(real)}</>;
  const est = estOf(row);
  if (est !== null) {
    return (
      <span className="text-gray-500" title={EST_TITLE}>
        ~{money(est)}
      </span>
    );
  }
  return <span className="text-gray-300">—</span>;
}

/** The cost of a set of questions (real plus estimated), how many have one, and how much of it is estimated. */
function totalCost(rows: Pick<Row, "cost_usd" | "cost_est">[]): { total: number; counted: number; estimated: number } {
  let total = 0;
  let counted = 0;
  let estimated = 0;
  for (const r of rows) {
    const est = estOf(r);
    const c = costOf(r) ?? est;
    if (c === null) continue;
    total += c;
    counted++;
    if (est !== null) estimated += est;
  }
  return { total, counted, estimated };
}

const OUTCOME_WORDS = { answered: "Answered", could_not_help: "Couldn't help", error: "Broke" } as const;

function OutcomePill({ outcome }: { outcome: Row["outcome"] }) {
  return (
    <span
      className={clsx(
        "inline-flex rounded-md px-2 py-0.5 text-xs font-medium",
        outcome === "answered" && "bg-emerald-50 text-emerald-700",
        outcome === "could_not_help" && "bg-amber-100 text-amber-800",
        outcome === "error" && "bg-red-50 text-red-700",
      )}
    >
      {OUTCOME_WORDS[outcome] ?? outcome}
    </span>
  );
}

/** The whole chat behind one row of the log, oldest question first. */
export function ChatPanel({ row, onClose, onResolve }: { row: Row; onClose: () => void; onResolve?: (resolved: boolean) => void }) {
  const [turns, setTurns] = useState<Turn[] | null>(null);
  const [ready, setReady] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setTurns(null);
    setError(null);
    (async () => {
      try {
        const { data } = await supabaseBrowser().auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch("/api/help/usage?chat=" + encodeURIComponent(row.id), {
          cache: "no-store",
          headers: token ? { Authorization: "Bearer " + token } : {},
        });
        const json = (await res.json().catch(() => null)) as { ready?: boolean; turns?: Turn[]; error?: string } | null;
        if (!live) return;
        if (!res.ok || !json) throw new Error(json?.error ?? "The chat couldn't load. Close this and try again.");
        setReady(json.ready !== false);
        setTurns(json.turns ?? []);
      } catch (e) {
        if (!live) return;
        setTurns([]);
        setError(e instanceof Error ? e.message : "The chat couldn't load. Close this and try again.");
      }
    })();
    return () => {
      live = false;
    };
  }, [row.id]);

  // Before answers were kept (or with the chat key missing) there is only the row itself.
  const list: Turn[] = turns?.length ? turns : [{ ...row, answer: null }];
  const alone = !!turns && list.length === 1 && row.turn > 1;
  const chatCost = totalCost(list);

  return (
    <div className="flex h-full flex-col bg-white">
      <div className="flex items-start justify-between gap-3 border-b border-gray-100 px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-gray-900">{row.user_name || "Unknown"}&apos;s chat with Sage</h2>
          <p className="mt-0.5 truncate text-sm text-gray-500">
            {when(list[0].created_at)} · {row.page_title || row.pathname || "Unknown page"}
            {turns !== null && chatCost.counted > 0 && (
              <>
                {" · "}
                <span
                  className="font-medium text-gray-700"
                  title={chatCost.estimated > 0 ? "What this whole chat cost in AI usage. " + EST_TITLE : "What this whole chat cost in AI usage"}
                >
                  {chatCost.estimated > 0 ? "~" : ""}
                  {money(chatCost.total)} for this chat
                </span>
              </>
            )}
          </p>
        </div>
        {onResolve && fellShort(row) && (
          <button
            type="button"
            onClick={() => onResolve(!row.resolved_at)}
            className={clsx(
              "ml-auto inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition",
              row.resolved_at ? "border border-gray-200 text-gray-600 hover:bg-gray-50" : "bg-gray-900 text-white hover:bg-gray-800",
            )}
          >
            <Check size={14} /> {row.resolved_at ? "Resolved · put back" : "Mark resolved"}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-lg p-1.5 text-gray-400 transition hover:bg-gray-100 hover:text-gray-700"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
        {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {!ready && !error && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            Sage&apos;s answers aren&apos;t being kept yet. Ask Blake to apply the Sage chat migration; chats from then on
            will open here in full.
          </div>
        )}
        {alone && ready && !error && (
          <p className="text-sm text-gray-500">
            This was question {row.turn} of a chat from before whole chats were kept, so only this question can be shown.
          </p>
        )}
        {turns === null && <div className="h-24 animate-pulse rounded-xl bg-gray-100" />}
        {turns !== null &&
          list.map((t) => (
            <div key={t.id} className={clsx("space-y-2", t.id === row.id && list.length > 1 && "rounded-xl bg-amber-50/60 p-3 -mx-3")}>
              <div className="flex justify-end">
                <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gray-900 px-3.5 py-2 text-sm text-white">
                  {t.question}
                </div>
              </div>
              <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-gray-200 bg-gray-50 px-3.5 py-2 text-sm text-gray-900">
                {t.answer ? (
                  <div className="whitespace-pre-wrap break-words">{t.answer}</div>
                ) : (
                  <div className="text-gray-500">
                    {t.answer === "" ? "Sage sent no text back." : "Sage's answer to this question wasn't saved."}
                  </div>
                )}
              </div>
              <Workbooks row={t} />
              <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500">
                <OutcomePill outcome={t.outcome} />
                <span>{whatSageDid(t)}</span>
                {t.tool_error_count > 0 && (
                  <span className="font-medium text-amber-700">
                    {t.tool_error_count === 1 ? "1 step failed" : t.tool_error_count + " steps failed"}
                  </span>
                )}
                <span>
                  {when(t.created_at)} · {Math.round(Number(t.duration_seconds))} sec
                  {(costOf(t) ?? estOf(t)) !== null && (
                    <>
                      {" · "}
                      <Cost row={t} />
                    </>
                  )}
                </span>
                {t.rating === 1 && <ThumbsUp size={13} className="text-emerald-600" aria-label="Helpful" />}
                {t.rating === -1 && <ThumbsDown size={13} className="text-red-600" aria-label="Not helpful" />}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}

/** Questions (or chats) per page of the log. */
const PAGE_SIZE = 50;

type View = "chats" | "questions";
const VIEW_KEY = "fmg.sageUsage.view";

const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

export default function SageUsagePage() {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ready, setReady] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [person, setPerson] = useState("all");
  const [show, setShow] = useState<Show>("all");
  // The dashboard's "Where Sage fell short" card links here with ?show=attention.
  useEffect(() => {
    const asked = new URLSearchParams(window.location.search).get("show");
    if (asked && SHOW.some((s) => s.value === asked)) setShow(asked as Show);
  }, []);
  // One row per chat, or one per question. Remembered on this computer.
  const [view, setView] = useState<View>("chats");
  const [hasChats, setHasChats] = useState(true);
  useEffect(() => {
    const saved = window.localStorage.getItem(VIEW_KEY);
    if (saved === "questions" || saved === "chats") setView(saved);
  }, []);
  const pickView = (v: View) => {
    setView(v);
    window.localStorage.setItem(VIEW_KEY, v);
  };
  const [page, setPage] = useState(0);
  // The row whose chat is open; kept while the panel slides shut.
  const [openRow, setOpenRow] = useState<Row | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [canResolve, setCanResolve] = useState(false);
  const [hasFiles, setHasFiles] = useState(true);
  const [hasCost, setHasCost] = useState(true);
  // How many real costs the estimates were checked against (0 = not yet).
  const [estChecked, setEstChecked] = useState(0);

  /** Shown at once; put back if the save fails. */
  async function resolve(r: Row, resolved: boolean) {
    const put = (at: string | null) => {
      setRows((list) => list?.map((x) => (x.id === r.id ? { ...x, resolved_at: at } : x)) ?? list);
      setOpenRow((x) => (x?.id === r.id ? { ...x, resolved_at: at } : x));
    };
    put(resolved ? new Date().toISOString() : null);
    setError(null);
    try {
      put(await saveResolved(r.id, resolved));
    } catch (e) {
      put(r.resolved_at ?? null);
      setError(e instanceof Error ? e.message : "That didn't save. Please try again.");
    }
  }

  useEffect(() => {
    let live = true;
    setRows(null);
    setError(null);
    (async () => {
      try {
        const { data } = await supabaseBrowser().auth.getSession();
        const token = data.session?.access_token;
        const res = await fetch(`/api/help/usage?days=${days}`, {
          cache: "no-store",
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const json = (await res.json().catch(() => null)) as { ready?: boolean; rows?: Row[]; canResolve?: boolean; hasFiles?: boolean; hasCost?: boolean; hasChats?: boolean; estimateCheckedAgainst?: number; error?: string } | null;
        if (!live) return;
        if (!res.ok || !json) throw new Error(json?.error ?? "The usage log couldn't load. Refresh the page to try again.");
        setReady(json.ready !== false);
        setCanResolve(json.canResolve === true);
        setHasFiles(json.hasFiles !== false);
        setHasCost(json.hasCost !== false);
        setHasChats(json.hasChats !== false);
        setEstChecked(Number(json.estimateCheckedAgainst) || 0);
        setRows(json.rows ?? []);
      } catch (e) {
        if (!live) return;
        setRows([]);
        setError(e instanceof Error ? e.message : "The usage log couldn't load. Refresh the page to try again.");
      }
    })();
    return () => {
      live = false;
    };
  }, [days]);

  // A new search or filter starts again at the first page.
  useEffect(() => setPage(0), [query, person, show, days, view]);

  const all = useMemo(() => rows ?? [], [rows]);
  const people = useMemo(
    () => [...new Set(all.map((r) => r.user_name || "Unknown"))].sort((a, b) => a.localeCompare(b)),
    [all],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((r) => {
      if (person !== "all" && (r.user_name || "Unknown") !== person) return false;
      if (show === "attention" && !needsLook(r)) return false;
      if (show === "resolved" && !r.resolved_at) return false;
      if (show === "files" && !r.files?.length) return false;
      if ((show === "answered" || show === "could_not_help" || show === "error") && r.outcome !== show) return false;
      if (show === "up" && r.rating !== 1) return false;
      if (show === "down" && r.rating !== -1) return false;
      if (!q) return true;
      return [r.question, r.user_name, r.page_title, r.pathname, whatSageDid(r), ...(r.files ?? []).map((f) => f.filename)].some((v) => (v ?? "").toLowerCase().includes(q));
    });
  }, [all, query, person, show]);

  // Chat by chat: a chat shows when any of its questions passes the filters.
  const byChat = view === "chats" && hasChats;
  const chats = useMemo(() => groupChats(all), [all]);
  const filteredChats = useMemo(() => {
    const keep = new Set(filtered.map((r) => r.id));
    return chats.filter((c) => c.questions.some((r) => keep.has(r.id)));
  }, [chats, filtered]);

  /* One sentence instead of a row of tiles: the same facts, read once. */
  const summary = useMemo(() => {
    if (!all.length) return null;
    const askers = new Set(all.map((r) => r.user_name || "Unknown")).size;
    const missed = all.filter((r) => r.outcome === "could_not_help").length;
    const broke = all.filter((r) => r.outcome === "error").length;
    const down = all.filter((r) => r.rating === -1).length;
    const up = all.filter((r) => r.rating === 1).length;
    const books = all.reduce((n, r) => n + (r.files?.length ?? 0), 0);
    const byPerson = new Map<string, number>();
    for (const r of all) byPerson.set(r.user_name || "Unknown", (byPerson.get(r.user_name || "Unknown") ?? 0) + 1);
    const spent = totalCost(all);
    const top = [...byPerson.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([n, c]) => `${n} ${c}`);
    return {
      line: `${all.length.toLocaleString()} ${all.length === 1 ? "question" : "questions"}${hasChats ? ` in ${chats.length.toLocaleString()} ${chats.length === 1 ? "chat" : "chats"}` : ""} from ${askers} ${askers === 1 ? "person" : "people"}. Sage couldn't help with ${missed}, ${broke} broke, ${down} marked not helpful and ${up} marked helpful.${books ? ` Sage made ${books} ${books === 1 ? "workbook" : "workbooks"}.` : ""}${spent.counted ? ` Cost: ${spent.estimated > 0 ? "about " : ""}${money(spent.total)}${spent.estimated > 0 ? ` (${money(spent.estimated)} of it estimated)` : ""}, ${money(spent.total / spent.counted)} a question on average.` : ""}`,
      who: top.join(" · "),
    };
  }, [all, chats, hasChats]);

  function download() {
    const head = ["When", "Who", "Role", "Page", "Question", "Follow-up", "What Sage did", "Workbooks", "How it ended", "Seconds", "Cost", "Cost is", "Rating", "Resolved"];
    const lines = filtered.map((r) =>
      [
        new Date(r.created_at).toLocaleString("en-US"),
        r.user_name ?? "",
        r.role ?? "",
        r.page_title || r.pathname || "",
        r.question,
        r.turn > 1 ? "yes" : "no",
        whatSageDid(r),
        (r.files ?? []).map((f) => f.filename).join("; "),
        r.outcome === "answered" ? "Answered" : r.outcome === "could_not_help" ? "Couldn't help" : "Broke",
        r.duration_seconds,
        (costOf(r) ?? estOf(r))?.toFixed(4) ?? "",
        costOf(r) !== null ? "Actual" : estOf(r) !== null ? "Estimated" : "",
        r.rating === 1 ? "Helpful" : r.rating === -1 ? "Not helpful" : "",
        r.resolved_at ? new Date(r.resolved_at).toLocaleString("en-US") : "",
      ]
        .map(csvCell)
        .join(","),
    );
    const blob = new Blob([[head.map(csvCell).join(","), ...lines].join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sage-usage-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  const loading = rows === null;
  // Marking questions resolved can shrink a filtered list, so never sit past its last page.
  const listed = byChat ? filteredChats.length : filtered.length;
  const totalPages = Math.max(1, Math.ceil(listed / PAGE_SIZE));
  const current = Math.min(page, totalPages - 1);
  const shown = byChat ? [] : filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const shownChats = byChat ? filteredChats.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE) : [];
  const pageButton =
    "rounded-lg border border-gray-200 bg-white px-4 py-1.5 text-xs font-medium text-gray-600 transition hover:bg-gray-50 disabled:cursor-default disabled:opacity-30";
  const turnPage = (to: number) => {
    setPage(to);
    window.scrollTo({ top: 0 });
  };
  const select =
    "shrink-0 rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-sm font-medium text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300";

  return (
    <div className="px-4 md:px-8 py-4 md:py-5 space-y-3">
      <PageMeta title="Sage Usage" description="What the team asks Sage, and where Sage falls short." />

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[240px] max-w-[460px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search questions, people or pages…"
            aria-label="Search the usage log"
            className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-3 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
        </div>
        <FilterSelect value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Who asked" className={select}>
          <option value="all">Everyone</option>
          {people.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect value={show} onChange={(e) => setShow(e.target.value as Show)} aria-label="Which questions" className={select}>
          {SHOW.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </FilterSelect>
        <FilterSelect value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Period" className={select}>
          {PERIODS.map((p) => (
            <option key={p.days} value={p.days}>
              {p.label}
            </option>
          ))}
        </FilterSelect>
        {hasChats && (
          <div className="flex shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-white text-sm font-medium" role="group" aria-label="Show the log">
            {(["chats", "questions"] as View[]).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={view === v}
                onClick={() => pickView(v)}
                className={clsx("px-3 py-1.5 transition", view === v ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-50")}
              >
                {v === "chats" ? "By chat" : "By question"}
              </button>
            ))}
          </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={download}
            disabled={!filtered.length}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-gray-800 disabled:opacity-40"
          >
            <Download size={14} /> Download
          </button>
        </div>
      </div>

      {summary && (
        <p className="text-sm text-gray-700">
          {summary.line} <span className="text-gray-500">Most questions: {summary.who}.</span>
        </p>
      )}

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {ready && !hasFiles && !error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Workbooks Sage makes aren&apos;t being kept yet. Blake needs to run the database update; workbooks made after
          that will show here.
        </div>
      )}
      {ready && !hasCost && !error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Real costs aren&apos;t being kept yet, so every cost below is an estimate. Blake needs to run the database
          update; questions asked after that will show what they actually cost.
        </div>
      )}
      {!ready && !error && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          The usage log isn&apos;t set up in the database yet, so nothing is being recorded. Ask Blake to apply the Sage
          usage migration, then come back.
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 text-left text-[11px] uppercase tracking-wider text-gray-500">
              <th className="px-3 py-2.5 font-semibold">When</th>
              <th className="px-3 py-2.5 font-semibold">Who</th>
              <th className="px-3 py-2.5 font-semibold">Page</th>
              <th className="px-3 py-2.5 font-semibold">{byChat ? "Chat" : "Question"}</th>
              <th className="px-3 py-2.5 font-semibold">What Sage did</th>
              <th className="px-3 py-2.5 font-semibold">How it ended</th>
              <th className="px-3 py-2.5 text-right font-semibold">Cost</th>
              <th className="px-3 py-2.5 text-center font-semibold">Rating</th>
            </tr>
          </thead>
          <tbody>
            {loading &&
              [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                <tr key={i} className="border-b border-gray-50">
                  {[60, 50, 70, 240, 150, 80, 40, 30].map((w, j) => (
                    <td key={j} className="px-3 py-3">
                      <div className="h-3 animate-pulse rounded bg-gray-100" style={{ width: w }} />
                    </td>
                  ))}
                </tr>
              ))}
            {!loading &&
              shownChats.map((c) => {
                const first = c.questions[0];
                const n = c.questions.length;
                const did = [...new Set(c.questions.flatMap((r) => whatSageDid(r).split(", ")))];
                const pages = [...new Set(c.questions.map((r) => r.page_title || r.pathname || "—"))];
                const seconds = c.questions.reduce((t, r) => t + Number(r.duration_seconds || 0), 0);
                return (
                  <tr
                    key={c.key}
                    onClick={() => {
                      setOpenRow(openingQuestion(c));
                      setChatOpen(true);
                    }}
                    className={clsx(
                      "cursor-pointer border-b border-gray-50 align-top transition hover:bg-gray-50",
                      c.needsLook > 0 && "bg-amber-50/40 hover:bg-amber-50",
                    )}
                  >
                    <td className="whitespace-nowrap px-3 py-2.5 text-gray-600">{when(c.startedAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <div className="font-medium text-gray-900">{first.user_name || "Unknown"}</div>
                      {first.role && <div className="text-xs capitalize text-gray-500">{first.role}</div>}
                    </td>
                    <td className="max-w-[180px] px-3 py-2.5 text-gray-600">
                      <div className="truncate" title={pages.join(", ")}>
                        {pages[0]}
                      </div>
                      {pages.length > 1 && <div className="text-xs text-gray-400">and {pages.length - 1} more</div>}
                    </td>
                    <td className="min-w-[280px] max-w-[520px] px-3 py-2.5 text-gray-900">
                      <button type="button" className="line-clamp-2 whitespace-pre-wrap text-left" title="Open the full chat">
                        {first.question}
                      </button>
                      {c.questions.slice(1, 3).map((r) => (
                        <div key={r.id} className="mt-0.5 truncate text-xs text-gray-500">
                          then: {r.question}
                        </div>
                      ))}
                      <div className="mt-0.5 text-xs font-medium text-gray-500">
                        {n === 1 ? "1 question" : `${n} questions`}
                        {n > 3 ? ` (${n - 3} more not shown)` : ""}
                      </div>
                    </td>
                    <td className="max-w-[240px] px-3 py-2.5 text-gray-600">
                      {did.slice(0, 4).join(", ")}
                      {did.length > 4 ? `, and ${did.length - 4} more` : ""}
                      {c.workbooks > 0 && (
                        <div className="mt-0.5 text-xs text-gray-500">{c.workbooks === 1 ? "1 workbook" : `${c.workbooks} workbooks`}</div>
                      )}
                      <div className="mt-0.5 text-xs text-gray-400">{Math.round(seconds)} sec in all</div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <OutcomePill outcome={c.outcome} />
                      {c.fellShort > 0 && (
                        <div className={clsx("mt-1 text-xs font-medium", c.needsLook > 0 ? "text-amber-700" : "text-emerald-700")}>
                          {c.needsLook > 0
                            ? `${c.needsLook} of ${n} ${c.needsLook === 1 ? "needs" : "need"} a look`
                            : `${c.fellShort} fell short, resolved`}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-gray-700">
                      {c.costCounted > 0 ? (
                        <span className={c.costEstimated > 0 ? "text-gray-500" : undefined} title={c.costEstimated > 0 ? EST_TITLE : undefined}>
                          {c.costEstimated > 0 ? "~" : ""}
                          {money(c.cost)}
                        </span>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-center">
                      {c.up + c.down === 0 && <span className="text-gray-300">—</span>}
                      {c.up > 0 && (
                        <span className="inline-flex items-center gap-0.5 text-emerald-600">
                          <ThumbsUp size={14} aria-label="Helpful" />
                          {c.up > 1 && <span className="text-xs">{c.up}</span>}
                        </span>
                      )}
                      {c.down > 0 && (
                        <span className="ml-1 inline-flex items-center gap-0.5 text-red-600">
                          <ThumbsDown size={14} aria-label="Not helpful" />
                          {c.down > 1 && <span className="text-xs">{c.down}</span>}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            {!loading &&
              shown.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => {
                    setOpenRow(r);
                    setChatOpen(true);
                  }}
                  className={clsx(
                    "cursor-pointer border-b border-gray-50 align-top transition hover:bg-gray-50",
                    needsLook(r) && "bg-amber-50/40 hover:bg-amber-50",
                  )}
                >
                  <td className="whitespace-nowrap px-3 py-2.5 text-gray-600">{when(r.created_at)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <div className="font-medium text-gray-900">{r.user_name || "Unknown"}</div>
                    {r.role && <div className="text-xs capitalize text-gray-500">{r.role}</div>}
                  </td>
                  <td className="max-w-[180px] px-3 py-2.5 text-gray-600">
                    <div className="truncate" title={r.pathname ?? ""}>
                      {r.page_title || r.pathname || "—"}
                    </div>
                  </td>
                  <td className="min-w-[280px] max-w-[520px] px-3 py-2.5 text-gray-900">
                    <button type="button" className="line-clamp-3 whitespace-pre-wrap text-left" title="Open the full chat">
                      {r.question}
                    </button>
                    {r.turn > 1 && <div className="mt-0.5 text-xs text-gray-500">Follow-up (question {r.turn} in the chat)</div>}
                  </td>
                  <td className="max-w-[240px] px-3 py-2.5 text-gray-600">
                    {whatSageDid(r)}
                    {r.tool_error_count > 0 && (
                      <div className="mt-0.5 text-xs font-medium text-amber-700">
                        {r.tool_error_count === 1 ? "1 step failed" : `${r.tool_error_count} steps failed`}
                      </div>
                    )}
                    <Workbooks row={r} className="mt-1" />
                    <div className="mt-0.5 text-xs text-gray-400">{Math.round(Number(r.duration_seconds))} sec</div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <OutcomePill outcome={r.outcome} />
                    {canResolve && fellShort(r) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          resolve(r, !r.resolved_at);
                        }}
                        title={r.resolved_at ? "Put it back under Needs a look" : "Take it off the Needs a look list"}
                        className={clsx(
                          "mt-1 flex items-center gap-1 text-xs font-medium hover:underline",
                          r.resolved_at ? "text-emerald-700" : "text-gray-600 hover:text-gray-900",
                        )}
                      >
                        <Check size={12} /> {r.resolved_at ? "Resolved · put back" : "Mark resolved"}
                      </button>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-gray-700">
                    <Cost row={r} />
                  </td>
                  <td className="px-3 py-2.5 text-center">
                    {r.rating === 1 ? (
                      <ThumbsUp size={15} className="inline text-emerald-600" aria-label="Helpful" />
                    ) : r.rating === -1 ? (
                      <ThumbsDown size={15} className="inline text-red-600" aria-label="Not helpful" />
                    ) : (
                      <span className="text-gray-300">—</span>
                    )}
                  </td>
                </tr>
              ))}
          </tbody>
        </table>

        {!loading && !listed && (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <div className="mb-3 rounded-full bg-gray-100 p-3">
              <Search size={18} className="text-gray-400" />
            </div>
            <p className="text-sm font-medium text-gray-900">
              {all.length ? `No ${byChat ? "chats" : "questions"} match those filters` : "No questions in this period yet"}
            </p>
            <p className="mt-1 max-w-sm text-sm text-gray-500">
              {all.length
                ? "Clear the search or choose Every question."
                : "Questions appear here as soon as someone asks Sage something."}
            </p>
          </div>
        )}
      </div>

      {!loading && listed > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-gray-500">
          <span className="tabular-nums">
            Showing {(current * PAGE_SIZE + 1).toLocaleString()}–{(current * PAGE_SIZE + (byChat ? shownChats.length : shown.length)).toLocaleString()} of{" "}
            {listed.toLocaleString()} {byChat ? (listed === 1 ? "chat" : "chats") : listed === 1 ? "question" : "questions"}
            {byChat
              ? filteredChats.length !== chats.length
                ? ` (${chats.length.toLocaleString()} in this period)`
                : ""
              : filtered.length !== all.length
                ? ` (${all.length.toLocaleString()} in this period)`
                : ""}
          </span>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-xs tabular-nums text-gray-400">
                Page {current + 1} of {totalPages}
              </span>
              <button type="button" disabled={current === 0} onClick={() => turnPage(current - 1)} className={pageButton}>
                Previous
              </button>
              <button type="button" disabled={current + 1 >= totalPages} onClick={() => turnPage(current + 1)} className={pageButton}>
                Next
              </button>
            </div>
          )}
        </div>
      )}

      <p className="text-xs text-gray-500">
        &ldquo;Couldn&apos;t help&rdquo; is judged from Sage&apos;s wording, so treat it as a pointer rather than an exact count.
        By chat shows one row for each chat, with its questions, total cost and whether any part fell short; By question shows every question on its own row. A filter keeps a chat when any of its questions matches. Click a row to read the whole chat. Mark resolved takes a question off Needs a look and off the dashboard card. Answers are kept from December 4, 2026; earlier questions have none.
        A workbook Sage made shows under what Sage did; click it to download. It is built again when you click, so a sheet
        that looks data up shows today&apos;s numbers. Workbooks made before this was switched on can&apos;t be shown.
        Cost is what Sage&apos;s own thinking and writing was billed for that question; open a chat to see its total. A
        blog post or email Sage has drafted for you is billed separately and isn&apos;t in it. Real costs are kept from
        December 8, 2026. A cost with a ~ in front is an estimate for an earlier question, worked out from the steps Sage
        ran, the length of the answer and how recently Sage had been used: good for totals, rough for any one question.{" "}
        {estChecked > 0
          ? `Estimates are scaled to match the real cost of the last ${estChecked.toLocaleString()} questions that have one.`
          : "Estimates haven't been checked against real costs yet; they adjust on their own once 20 questions have one."}
      </p>

      <SlideOver open={chatOpen} onClose={() => setChatOpen(false)}>
        {openRow && (
          <ChatPanel row={openRow} onClose={() => setChatOpen(false)} onResolve={canResolve ? (yes) => resolve(openRow, yes) : undefined} />
        )}
      </SlideOver>
    </div>
  );
}
