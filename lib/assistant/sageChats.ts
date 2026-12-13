/**
 * Sage Usage, chat by chat: the questions of the log grouped into the chats
 * they were asked in. Pure, so it can be checked without a database.
 *
 * A chat is one person's (chat_id + who asked). A question with no chat key
 * (asked before whole chats were kept) is a chat of its own.
 */

export type ChatQuestion = {
  id: string;
  created_at: string;
  user_name: string | null;
  chat_id?: string | null;
  outcome: "answered" | "could_not_help" | "error";
  rating: 1 | -1 | null;
  tool_error_count: number;
  resolved_at?: string | null;
  cost_usd?: number | string | null;
  cost_est?: number | null;
  files?: unknown[];
};

export type Chat<T extends ChatQuestion> = {
  key: string;
  /** Oldest question first. */
  questions: T[];
  startedAt: string;
  lastAt: string;
  /** Questions Sage fell short on (couldn't help, broke, a failed step, or marked not helpful). */
  fellShort: number;
  /** Of those, how many nobody has marked resolved. */
  needsLook: number;
  /** The worst ending in the chat: broke, then couldn't help, then answered. */
  outcome: ChatQuestion["outcome"];
  up: number;
  down: number;
  /** Real plus estimated cost of the questions that have one. */
  cost: number;
  /** How much of `cost` is estimated. */
  costEstimated: number;
  /** How many questions have a cost at all. */
  costCounted: number;
  workbooks: number;
};

const short = (q: ChatQuestion) => q.outcome !== "answered" || q.rating === -1 || q.tool_error_count > 0;

const realCost = (q: ChatQuestion): number | null =>
  q.cost_usd === null || q.cost_usd === undefined || !Number.isFinite(Number(q.cost_usd)) ? null : Number(q.cost_usd);

/** Group questions into chats, newest chat (by its latest question) first. */
export function groupChats<T extends ChatQuestion>(rows: T[]): Chat<T>[] {
  const by = new Map<string, T[]>();
  for (const r of rows) {
    const key = r.chat_id ? `${r.chat_id}|${r.user_name ?? ""}` : `q:${r.id}`;
    const list = by.get(key);
    if (list) list.push(r);
    else by.set(key, [r]);
  }
  const chats: Chat<T>[] = [];
  for (const [key, list] of by) {
    const questions = [...list].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
    let cost = 0;
    let costEstimated = 0;
    let costCounted = 0;
    for (const q of questions) {
      const real = realCost(q);
      const est = real === null && typeof q.cost_est === "number" && Number.isFinite(q.cost_est) ? q.cost_est : null;
      const c = real ?? est;
      if (c === null) continue;
      cost += c;
      costCounted++;
      if (est !== null) costEstimated += est;
    }
    chats.push({
      key,
      questions,
      startedAt: questions[0].created_at,
      lastAt: questions[questions.length - 1].created_at,
      fellShort: questions.filter(short).length,
      needsLook: questions.filter((q) => short(q) && !q.resolved_at).length,
      outcome: questions.some((q) => q.outcome === "error")
        ? "error"
        : questions.some((q) => q.outcome === "could_not_help")
          ? "could_not_help"
          : "answered",
      up: questions.filter((q) => q.rating === 1).length,
      down: questions.filter((q) => q.rating === -1).length,
      cost,
      costEstimated,
      costCounted,
      workbooks: questions.reduce((n, q) => n + (q.files?.length ?? 0), 0),
    });
  }
  return chats.sort((a, b) => b.lastAt.localeCompare(a.lastAt) || b.key.localeCompare(a.key));
}

/** The question to open a chat at: the first one still needing a look, else the first. */
export function openingQuestion<T extends ChatQuestion>(chat: Chat<T>): T {
  return chat.questions.find((q) => short(q) && !q.resolved_at) ?? chat.questions[0];
}
