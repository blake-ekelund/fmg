import Anthropic from "@anthropic-ai/sdk";
import { supabaseServer } from "@/lib/supabaseServer";

/**
 * Self Improvement (/self-improvement): the daily review.
 *
 * What it can see from the server is how the portal is being USED, not the
 * screens themselves: where Sage could not help or was marked not helpful,
 * bug reports still open on the Task List, and which pages people ask Sage
 * about most (a page that needs a lot of explaining is a page to improve).
 * Claude reads those and writes down a few concrete ideas, each with a brief
 * that can be handed to Claude Code.
 *
 * A review of the code and the pages themselves is done by Claude Code, which
 * has the repository; it files its ideas through POST /api/self-improvement.
 *
 * Tables: improvement_ideas, improvement_runs (migration 20261208000000).
 */

export const IDEA_KINDS = ["bug", "speed", "clarity", "missing", "sage", "cleanup"] as const;
export type IdeaKind = (typeof IDEA_KINDS)[number];
export const IDEA_EFFORTS = ["small", "medium", "large"] as const;
export type IdeaEffort = (typeof IDEA_EFFORTS)[number];
export const IDEA_STATUSES = ["new", "approved", "building", "done", "dismissed"] as const;
export type IdeaStatus = (typeof IDEA_STATUSES)[number];
export type IdeaSource = "daily_review" | "code_review" | "manual";

export type Idea = {
  id: string;
  created_at: string;
  source: IdeaSource;
  kind: IdeaKind;
  area: string;
  title: string;
  why: string;
  suggestion: string;
  effort: IdeaEffort;
  brief: string;
  status: IdeaStatus;
  decided_at: string | null;
  decided_by_name: string | null;
  task_id: string | null;
  result_url: string | null;
  result_note: string | null;
};

export type NewIdea = Pick<Idea, "kind" | "area" | "title" | "why" | "suggestion" | "effort" | "brief">;

export const IDEA_COLUMNS =
  "id, created_at, source, kind, area, title, why, suggestion, effort, brief, status, decided_at, decided_by_name, task_id, result_url, result_note";

/** The table is missing until the migration is pushed. */
export const NOT_SET_UP = /improvement_ideas|improvement_runs|schema cache|does not exist/i;

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) : "");
const oneOf = <T extends string>(v: unknown, all: readonly T[], fallback: T): T =>
  all.includes(v as T) ? (v as T) : fallback;

export function fingerprint(area: string, title: string): string {
  return `${area}|${title}`
    .toLowerCase()
    .replace(/[^a-z0-9|/]+/g, " ")
    .trim()
    .slice(0, 300);
}

/** Tidies whatever came in (from Claude, or from Claude Code over the API) into rows that fit the table. */
export function cleanIdeas(raw: unknown): NewIdea[] {
  if (!Array.isArray(raw)) return [];
  const out: NewIdea[] = [];
  for (const r of raw as Record<string, unknown>[]) {
    const title = clip(r?.title, 160);
    if (!title) continue;
    out.push({
      title,
      kind: oneOf(r.kind, IDEA_KINDS, "clarity"),
      area: clip(r.area, 200),
      why: clip(r.why, 1500),
      suggestion: clip(r.suggestion, 2000),
      effort: oneOf(r.effort, IDEA_EFFORTS, "small"),
      brief: clip(r.brief, 6000),
    });
  }
  return out;
}

/** Files the ideas that are not already on the list. Returns how many were new. */
export async function fileIdeas(ideas: NewIdea[], source: IdeaSource): Promise<{ added: number; error: string | null }> {
  if (!ideas.length) return { added: 0, error: null };
  const rows = ideas.map((i) => ({ ...i, source, fingerprint: fingerprint(i.area, i.title) }));
  const { data, error } = await supabaseServer
    .from("improvement_ideas")
    .upsert(rows, { onConflict: "fingerprint", ignoreDuplicates: true })
    .select("id");
  return { added: data?.length ?? 0, error: error?.message ?? null };
}

/* ─── What the daily review reads ─── */

type SageMiss = { page: string; asked: string; question: string; ended: string; asked_by_role: string | null };
type Signals = {
  sageMisses: SageMiss[];
  bugReports: { title: string; details: string; notes: string; reported: string }[];
  busyPages: { page: string; questions: number; examples: string[] }[];
  alreadyListed: string[];
};

const DAYS = 14;

async function gather(): Promise<Signals> {
  const since = new Date(Date.now() - DAYS * 86_400_000).toISOString();

  // resolved_at (migration 20261204080000) marks a miss an owner already dealt
  // with; without the column the log still reads, it just can't skip those.
  const sageLog = (columns: string) =>
    supabaseServer
      .from("sage_usage_events")
      .select(columns)
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(1000);
  const SAGE_COLUMNS = "created_at, pathname, page_title, question, outcome, rating, tool_error_count, role, turn";

  const [sageFirst, bugs, listed] = await Promise.all([
    sageLog(SAGE_COLUMNS + ", resolved_at"),
    supabaseServer
      .from("tasks")
      .select("name, description, notes, created_at, status")
      .ilike("name", "Bug:%")
      .neq("status", "done")
      .order("created_at", { ascending: false })
      .limit(40),
    supabaseServer.from("improvement_ideas").select("area, title, status").order("created_at", { ascending: false }).limit(300),
  ]);

  type SageRow = {
    pathname: string | null;
    page_title: string | null;
    question: string;
    outcome: string;
    rating: number | null;
    tool_error_count: number;
    role: string | null;
    turn: number;
    created_at: string;
    resolved_at?: string | null;
  };
  const sage = sageFirst.error ? await sageLog(SAGE_COLUMNS) : sageFirst;
  const rows = ((sage.data ?? []) as unknown as SageRow[]).filter((r) => !r.resolved_at);

  const sageMisses: SageMiss[] = rows
    .filter((r) => r.outcome !== "answered" || r.rating === -1 || r.tool_error_count > 0)
    .slice(0, 60)
    .map((r) => ({
      page: r.pathname ?? "",
      asked: r.created_at.slice(0, 10),
      question: r.question.slice(0, 400),
      ended:
        r.rating === -1
          ? "marked not helpful"
          : r.outcome === "could_not_help"
            ? "Sage could not help"
            : r.outcome === "error"
              ? "Sage hit an error"
              : "a lookup failed along the way",
      asked_by_role: r.role,
    }));

  // First questions only: a follow-up belongs to the chat that started it.
  const byPage = new Map<string, string[]>();
  for (const r of rows) {
    if (r.turn > 1 || !r.pathname) continue;
    const list = byPage.get(r.pathname) ?? [];
    list.push(r.question.slice(0, 200));
    byPage.set(r.pathname, list);
  }
  const busyPages = [...byPage.entries()]
    .filter(([, q]) => q.length >= 3)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 10)
    .map(([page, q]) => ({ page, questions: q.length, examples: q.slice(0, 5) }));

  type BugRow = { name: string; description: string | null; notes: string | null; created_at: string };
  const bugReports = ((bugs.data ?? []) as BugRow[]).map((b) => ({
    title: b.name.replace(/^Bug:\s*/i, ""),
    details: (b.description ?? "").slice(0, 800),
    // The notes hold the page it was reported from; the reporter's name and email are left out.
    notes: (b.notes ?? "")
      .split("\n")
      .filter((l) => /^(Page|Screen|Brand filter):/i.test(l))
      .join(" · "),
    reported: b.created_at.slice(0, 10),
  }));

  const alreadyListed = ((listed.data ?? []) as { area: string; title: string; status: string }[]).map(
    (i) => `${i.area || "portal"}: ${i.title} (${i.status})`,
  );

  return { sageMisses, bugReports, busyPages, alreadyListed };
}

/* ─── Claude writes the ideas ─── */

const MODEL = "claude-opus-5-5";

const SYSTEM = `You are reviewing an internal business portal (the "FMG Portal") used by a small team at a fragrance and personal-care company. It covers sales, customers, orders, inventory, products, email marketing, storefront admin, accounting helpers and a built-in assistant called Sage. It is a Next.js app; changes are made by Claude Code from a written brief.

Each day you are given what the last two weeks of use show: questions where Sage fell short, bug reports that are still open, and the pages people ask Sage about most. From that, write down the few improvements most worth making. Rules:
- Only propose what the evidence supports. If there is little evidence, return few ideas or none. Never invent a problem.
- Each idea is one concrete change to one page or to Sage, not a theme. Prefer small, clearly useful changes.
- Do not repeat anything in the "already on the list" section, including ideas that were dismissed.
- Several questions about the same thing on one page usually mean the page should show or explain that thing itself.
- A question Sage could not answer usually means Sage is missing a lookup or a guide page, or the page lacks a feature.
- Each Sage question has the date it was asked. Sage is improved often, so a miss from more than a few days ago may already be fixed: only raise it if the same thing was also missed recently, and say in "why" when it was last seen.
- Write for a non-technical owner: plain words, short sentences, no jargon, no internal identifiers in title, why or suggestion.
- "brief" is for the engineer (Claude Code): say which page (its path), what to change, what done looks like, and what evidence prompted it. It may be technical. Do not include anyone's name or email.
- "area" is the page path the idea is about (for example /customers), or "sage" for the assistant, or "" for the whole portal.
- kind: bug (something is broken), speed (something is slow), clarity (confusing or hard to find), missing (a feature people keep needing), sage (the assistant should do or know something), cleanup (remove or simplify).
- effort: small (under an hour), medium (a few hours), large (a day or more).
Return at most 6 ideas, most valuable first.`;

const SCHEMA = {
  type: "object",
  properties: {
    ideas: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          kind: { type: "string", enum: [...IDEA_KINDS] },
          area: { type: "string" },
          why: { type: "string" },
          suggestion: { type: "string" },
          effort: { type: "string", enum: [...IDEA_EFFORTS] },
          brief: { type: "string" },
        },
        required: ["title", "kind", "area", "why", "suggestion", "effort", "brief"],
        additionalProperties: false,
      },
    },
  },
  required: ["ideas"],
  additionalProperties: false,
} as const;

let client: Anthropic | null = null;

export type ReviewResult = {
  ok: boolean;
  added: number;
  read: { sageMisses: number; bugReports: number; busyPages: number };
  note: string;
};

/** One daily review: read the signals, ask Claude, file what is new, log the run. */
export async function runDailyReview(): Promise<ReviewResult> {
  const signals = await gather();
  const read = {
    sageMisses: signals.sageMisses.length,
    bugReports: signals.bugReports.length,
    busyPages: signals.busyPages.length,
  };

  let added = 0;
  let note = "";
  let ok = true;

  if (read.sageMisses + read.bugReports + read.busyPages === 0) {
    note = "Nothing to read: no open bug reports and no Sage questions in the last two weeks.";
  } else if (!process.env.ANTHROPIC_API_KEY) {
    ok = false;
    note = "The review could not run: ANTHROPIC_API_KEY is not set.";
  } else {
    try {
      client ??= new Anthropic();
      const res = await client.beta.messages.create({
        model: MODEL,
        max_tokens: 8000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: [{ model: "claude-opus-4-8" }],
        system: SYSTEM,
        output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
        messages: [
          {
            role: "user",
            content: [
              `# Where Sage fell short (last ${DAYS} days)`,
              JSON.stringify(signals.sageMisses, null, 1),
              "# Open bug reports",
              JSON.stringify(signals.bugReports, null, 1),
              "# Pages people ask Sage about most",
              JSON.stringify(signals.busyPages, null, 1),
              "# Already on the list (do not repeat)",
              signals.alreadyListed.join("\n") || "(nothing yet)",
            ].join("\n\n"),
          },
        ],
      });
      const text = res.content.find((b) => b.type === "text");
      if (res.stop_reason === "refusal" || !text || text.type !== "text") {
        ok = false;
        note = "The review came back empty. It will try again tomorrow.";
      } else {
        const ideas = cleanIdeas((JSON.parse(text.text) as { ideas?: unknown }).ideas);
        const filed = await fileIdeas(ideas, "daily_review");
        added = filed.added;
        if (filed.error) {
          ok = false;
          note = `The ideas could not be saved: ${filed.error}`;
        } else {
          note = added ? `Added ${added} new idea${added === 1 ? "" : "s"}.` : "Nothing new worth adding today.";
        }
      }
    } catch (e) {
      ok = false;
      note = `The review failed: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500);
    }
  }

  await supabaseServer.from("improvement_runs").insert({ source: "daily_review", read, added, note });
  return { ok, added, read, note };
}
