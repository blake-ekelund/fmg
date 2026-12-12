/**
 * Estimated cost for Sage questions that have no real one: everything asked
 * before costs were kept (sage_usage_events.cost_usd, migration 20261208010000).
 *
 * The estimate rebuilds the bill from what the log has always kept:
 *
 *  - Sage's instructions and tool list are sent on every round trip. They are
 *    cached for five minutes, so a question asked while someone of the same
 *    role had just used Sage reads them cheaply; a question asked cold pays to
 *    write the cache once. The log's own timestamps say which it was, and
 *    this is the biggest part of most questions.
 *  - Each step Sage ran is another round trip, and its result is re-read on
 *    every round after it.
 *  - The chat so far is re-read each round (later questions carry more).
 *  - The answer's length, plus a little thinking per round, is the output.
 *
 * Step results and thinking aren't in the log, so typical sizes stand in for
 * them. Once enough questions have a real cost, the whole estimate is scaled
 * so that it adds up to the real total for those questions.
 *
 * Worked out when the log is read and never saved: a real cost is never
 * overwritten. Good for totals; rough for any single question.
 */

/** Real costs needed before estimates are scaled to them. */
export const CALIBRATE_MIN_ROWS = 20;
/**
 * Estimates are for old questions, asked when the whole guide was sent every
 * time. Real costs from after that changed are much lower and would drag the
 * estimates down with them, so only real costs up to this moment are used to
 * scale an estimate.
 */
export const CALIBRATE_BEFORE = "2026-12-13T00:00:00Z";

const CACHE_MINUTES = 5;
const MAX_ROUNDS = 8;
/** Stand-ins for what the log doesn't keep. */
const TOOL_RESULT_TOKENS = 1500;
const TOOL_CALL_TOKENS = 100;
const THINKING_TOKENS_PER_ROUND = 200;
const CHARS_PER_TOKEN = 4;
const MAX_HISTORY_TOKENS = 30_000;

export type EstRow = {
  id: string;
  created_at: string;
  role: string | null;
  question: string | null;
  turn: number | null;
  tool_count: number | null;
  answer_chars: number | null;
  duration_seconds: number | string | null;
  cost_usd?: number | string | null;
};

/** Dollars per million tokens. */
export type Price = { input: number; output: number; cacheWrite: number; cacheRead: number };

export const realCost = (r: { cost_usd?: number | string | null }): number | null => {
  if (r.cost_usd === null || r.cost_usd === undefined) return null;
  const n = Number(r.cost_usd);
  return Number.isFinite(n) ? n : null;
};

/**
 * The unscaled estimate for every row, by id. Rows should include the
 * questions asked just before the ones you care about, so the cache check
 * can see them.
 */
export function rawEstimates(rows: EstRow[], promptTokens: (role: string | null) => number, price: Price): Map<string, number> {
  const out = new Map<string, number>();
  const sorted = [...rows].sort((a, b) => a.created_at.localeCompare(b.created_at));
  /** When each role's cached prompt was last touched. */
  const lastUse = new Map<string, number>();

  for (const r of sorted) {
    const end = new Date(r.created_at).getTime();
    const start = end - Math.max(0, Number(r.duration_seconds) || 0) * 1000;
    const role = r.role ?? "";
    const before = lastUse.get(role);
    const warm = before !== undefined && start - before <= CACHE_MINUTES * 60_000;
    lastUse.set(role, Math.max(before ?? 0, end));

    const tools = Math.max(0, Number(r.tool_count) || 0);
    const rounds = Math.min(MAX_ROUNDS, 1 + tools);
    const turn = Math.max(1, Number(r.turn) || 1);
    const questionChars = (r.question ?? "").length;
    const answerChars = Math.max(0, Number(r.answer_chars) || 0);
    const prompt = promptTokens(r.role);

    // Instructions + tool list: one cache write when cold, a cache read on every other round.
    const promptCost = warm ? rounds * prompt * price.cacheRead : prompt * price.cacheWrite + (rounds - 1) * prompt * price.cacheRead;
    // The chat so far, re-read each round. Earlier turns are taken to be about this one's size.
    const history = Math.min(MAX_HISTORY_TOKENS, (questionChars + (turn - 1) * (questionChars + answerChars)) / CHARS_PER_TOKEN);
    // Each step's result is read by every round after it.
    const toolReads = TOOL_RESULT_TOKENS * ((tools * (tools + 1)) / 2);
    const inputCost = (rounds * history + toolReads) * price.input;
    const outputCost = (answerChars / CHARS_PER_TOKEN + rounds * THINKING_TOKENS_PER_ROUND + tools * TOOL_CALL_TOKENS) * price.output;

    out.set(r.id, (promptCost + inputCost + outputCost) / 1_000_000);
  }
  return out;
}

/**
 * How far off the unscaled estimate is for the questions with a real cost:
 * multiply an estimate by `ratio` to correct it. 1 until there are enough.
 */
export function calibrationOf(rows: EstRow[], raw: Map<string, number>): { ratio: number; basedOn: number } {
  let real = 0;
  let guessed = 0;
  let n = 0;
  for (const r of rows) {
    const cost = realCost(r);
    const guess = raw.get(r.id);
    if (cost === null || cost <= 0 || !guess || r.created_at >= CALIBRATE_BEFORE) continue;
    real += cost;
    guessed += guess;
    n++;
  }
  if (n < CALIBRATE_MIN_ROWS || guessed <= 0) return { ratio: 1, basedOn: 0 };
  // A wild ratio means the sample is odd, not that the estimate is 10x out.
  return { ratio: Math.min(4, Math.max(0.25, real / guessed)), basedOn: n };
}

export const roundCost = (n: number) => Math.round(n * 1_000_000) / 1_000_000;
