import { supabaseServer } from "@/lib/supabaseServer";

/**
 * Usage log for Sage: one row per question (table sage_usage_events, migration
 * 20261204030000). It records what was asked, from which page, what Sage did
 * and how it ended, so the owner can see where the team leans on Sage and
 * where it falls short. Each row also keeps Sage's answer and the chat it
 * belongs to (migration 20261204070000), so an owner can open the whole
 * exchange from the Sage Usage page. Nobody else can read them.
 *
 * Everything here fails quietly. Until the migration is applied the inserts
 * error and Sage carries on exactly as before.
 */

export type SageOutcome = "answered" | "could_not_help" | "error";

/** What one question used at the AI provider, added up over every round of the answer. */
export type TokenTally = {
  input: number;
  output: number;
  /** Every token written to the cache, whichever kind. */
  cacheWrite: number;
  cacheRead: number;
  /** The part of cacheWrite kept for an hour (it costs more to write). */
  cacheWrite1h?: number;
};

/** Filled in by the agent loop as it runs tools. */
export type UsageTally = { tools: string[]; toolErrors: number; actions: number; model?: string; tokens?: TokenTally };

export const newTally = (): UsageTally => ({
  tools: [],
  toolErrors: 0,
  actions: 0,
  tokens: { input: 0, output: 0, cacheWrite: 0, cacheRead: 0 },
});

/* Dollars per million tokens, by model. Cache writes come in two kinds: kept
   for 5 minutes (1.25x input) or for an hour (2x input). Sage's instructions
   use the hour, the guide for the page you're on the 5 minutes. When Sage moves to
   another model, add its prices here or its questions are saved with no cost. */
const PRICES: Record<string, { input: number; output: number; cacheWrite: number; cacheWrite1h: number; cacheRead: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 5, cacheWrite1h: 8, cacheRead: 0.2 },
};

/** A model's prices per million tokens, or null when it has none here. */
export const priceFor = (model: string) => PRICES[model] ?? null;

/**
 * What a question cost, in dollars, at the price on the day it was asked.
 * Null when the model has no price here. It covers Sage's own thinking and
 * writing; a draft Sage has another generator write (a blog post, an email)
 * is billed by that generator and isn't in this number.
 */
export function costOf(model: string | undefined, t: TokenTally | undefined): number | null {
  const p = model ? PRICES[model] : undefined;
  if (!p || !t) return null;
  const hour = Math.min(t.cacheWrite, t.cacheWrite1h ?? 0);
  const dollars =
    (t.input * p.input + t.output * p.output + (t.cacheWrite - hour) * p.cacheWrite + hour * p.cacheWrite1h + t.cacheRead * p.cacheRead) / 1_000_000;
  return Math.round(dollars * 1_000_000) / 1_000_000;
}

/* Phrases Sage uses when it has no tool or no guide entry for the ask. A
   heuristic: it's here to surface gaps to look at, not to be exact. */
const COULD_NOT =
  /\b(can(?:'|’)t do that yet|i can(?:'|’)t (?:do|edit|change|create|delete|send|pause|place|post|push)|i(?:'|’)m not (?:sure|able)|i don(?:'|’)t have (?:a way|access|a tool)|isn(?:'|’)t something i can|not something i can|doesn(?:'|’)t include (?:it|that page)|ask blake)\b/i;

export function outcomeOf(answer: string, failed: boolean): SageOutcome {
  if (failed) return "error";
  return COULD_NOT.test(answer) ? "could_not_help" : "answered";
}

const MAX_ANSWER = 20_000;

/** A workbook Sage made in an answer (its Download button), kept so it can be opened from Sage Usage. */
export type UsageFile = { label: string; filename: string; spec: unknown };
/** A workbook's recipe is small unless Sage typed a big table into it; past this it isn't kept. */
const MAX_FILES_CHARS = 400_000;
function keepFiles(files: UsageFile[] | undefined): UsageFile[] | null {
  const list = (files ?? []).slice(0, 10);
  if (!list.length) return null;
  try {
    return JSON.stringify(list).length <= MAX_FILES_CHARS ? list : null;
  } catch {
    return null;
  }
}

export async function logSageUsage(row: {
  userId: string;
  role: string;
  pathname: string;
  pageTitle: string | null;
  question: string;
  turn: number;
  /** Shared by every question in the same chat (made by the widget). */
  chatId: string | null;
  tally: UsageTally;
  answer: string;
  /** The workbooks Sage offered as Download buttons in this answer. */
  files?: UsageFile[];
  failed: boolean;
  startedAt: number;
}): Promise<string | null> {
  try {
    const { data: who } = await supabaseServer.from("profiles").select("first_name, email").eq("id", row.userId).maybeSingle();
    const p = who as { first_name: string | null; email: string | null } | null;
    const base = {
        user_id: row.userId,
        user_name: p?.first_name?.trim() || p?.email || null,
        role: row.role,
        pathname: row.pathname,
        page_title: row.pageTitle,
        question: row.question.slice(0, 2000),
        turn: row.turn,
        tools_used: row.tally.tools.join(", "),
        tool_count: row.tally.tools.length,
        tool_error_count: row.tally.toolErrors,
        action_count: row.tally.actions,
        outcome: outcomeOf(row.answer, row.failed),
        answer_chars: row.answer.length,
        duration_seconds: Math.round((Date.now() - row.startedAt) / 100) / 10,
    };
    const insert = (values: Record<string, unknown>) =>
      supabaseServer.from("sage_usage_events").insert(values).select("id").single();
    const withChat = { ...base, chat_id: row.chatId, answer: row.answer.slice(0, MAX_ANSWER) };
    const files = keepFiles(row.files);
    const withFiles = files ? { ...withChat, files } : withChat;
    const t = row.tally.tokens;
    const spent =
      t && row.tally.model
        ? {
            model: row.tally.model,
            input_tokens: t.input,
            output_tokens: t.output,
            cache_write_tokens: t.cacheWrite,
            cache_read_tokens: t.cacheRead,
            cost_usd: costOf(row.tally.model, t),
          }
        : null;
    let { data, error } = await insert(spent ? { ...withFiles, ...spent } : withFiles);
    // The cost columns (20261208010000), the files column (20261204130000) and
    // the answer / chat columns aren't there until their migrations are
    // applied: keep logging the question the older way rather than losing the row.
    if (error && spent) ({ data, error } = await insert(withFiles));
    if (error && files) ({ data, error } = await insert(withChat));
    if (error) ({ data, error } = await insert(base));
    if (error || !data) return null;
    return data.id as string;
  } catch {
    return null;
  }
}

/** Thumbs up / down from the person who asked. Only their own rows. */
export async function rateSageUsage(userId: string, id: string, rating: 1 | -1): Promise<boolean> {
  try {
    const { data, error } = await supabaseServer
      .from("sage_usage_events")
      .update({ rating, rated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("user_id", userId)
      .select("id");
    return !error && !!data?.length;
  } catch {
    return false;
  }
}
