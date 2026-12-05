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

/** Filled in by the agent loop as it runs tools. */
export type UsageTally = { tools: string[]; toolErrors: number; actions: number };

export const newTally = (): UsageTally => ({ tools: [], toolErrors: 0, actions: 0 });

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
    let { data, error } = await insert(files ? { ...withChat, files } : withChat);
    // The files column (20261204130000) and the answer / chat columns aren't
    // there until their migrations are applied: keep logging the question the
    // older way rather than losing the row.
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
