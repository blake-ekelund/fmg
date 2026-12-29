import Anthropic from "@anthropic-ai/sdk";
import type { UserRole } from "@/components/UserContext";
import { datasetDateColumn, datasetsForRole, describeDatasets } from "@/lib/assistant/dataCatalog";
import { widgetSchema } from "@/lib/assistant/helpTools";
import { normalizeWidgets, runReportForPeriod } from "./run";
import { houseRulesText, lintWidgets } from "./rules";
import type { Widget, WidgetResult } from "./types";

/* Sage's suggestion tray on a report page. Two ways in:
     - a question ("which reps are growing wholesale this year?") → 2–4
       DIFFERENT ways to see the answer (headline number, trend, breakdown,
       list) for the person to pick from;
     - no question → the gaps in what the report already shows.
   Every option is test-run for the report's period under the viewer's role
   and dropped if it breaks a house rule, errors or comes back empty — so each
   card's preview is the real tile, and "Add" always adds something that works. */

const MODEL = "claude-opus-5-5";

export type Suggestion = {
  why: string;
  widget: Widget;
  /** The tile as it ran for the period, and its result — the card's live preview. */
  effective: Widget;
  result: WidgetResult;
};

export type SuggestOutput = {
  /** A short report title when the report has none yet (a fresh "describe it" report). */
  title: string | null;
  suggestions: Suggestion[];
};

function describeWidgets(widgets: Widget[]): string {
  if (!widgets.length) return "(empty — nothing yet)";
  return widgets
    .map((w) => `- [${w.type}${w.chart ? `/${w.chart}` : ""}] "${w.title}": ${JSON.stringify(w.query)}`)
    .join("\n");
}

/** Dates on a dataset's own date column are replaced by the report period — strip them so the tile reads cleanly. */
function withoutPeriodDates(w: Widget): Widget {
  const col = datasetDateColumn(w.query.dataset);
  if (!col || !w.query.filters?.length) return w;
  const DATE_OPS = new Set(["gt", "gte", "lt", "lte"]);
  const filters = w.query.filters.filter((f) => !(f.column === col && DATE_OPS.has(f.op)));
  const out: Widget = { ...w, query: { ...w.query, filters } };
  delete out.compare_query;
  delete out.compare_label;
  return out;
}

let client: Anthropic | null = null;

export async function suggestWidgets(
  report: { title: string; description: string | null; widgets: Widget[]; period?: unknown },
  role: UserRole,
  opts: { question?: string; period?: unknown; viewerId?: string } = {},
): Promise<SuggestOutput> {
  const datasets = datasetsForRole(role, opts.viewerId);
  if (!datasets.length) return { title: null, suggestions: [] };
  const question = opts.question?.trim().slice(0, 500) || "";
  const untitled = !report.widgets.length && /^untitled/i.test(report.title.trim());
  const today = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "America/Chicago" });

  const task = question
    ? `The person asked a question. Offer 3 or 4 DIFFERENT tiles that answer it, so they can pick the view they want — e.g. the headline number (kpi), the trend over time, a breakdown that explains it, a top list to act on. Don't offer two tiles that show the same thing the same way. Each "why" says in one plain sentence (≤ 20 words) what that view shows them.${
        untitled ? ' Also give the report a short plain "title" (≤ 6 words) for what they asked.' : ""
      }`
    : `Recommend 3 or 4 tiles that would make THIS report more useful for running the business — the gaps a sharp analyst would notice: a trend behind a headline number, a breakdown that explains it (brand, channel, product, customer, state), a top/bottom list to act on, an exception list (e.g. orders not yet in Fishbowl, low stock). Fit the report's topic; don't repeat what's there. Each "why" is one plain sentence for a busy owner (≤ 20 words).`;

  client ??= new Anthropic();
  const res = await client.beta.messages.create({
    model: MODEL,
    max_tokens: 8000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: [{ model: "claude-opus-4-8" }],
    output_config: { effort: "low" },
    system: `You are Sage, the analyst inside the FMG portal (Fragrance Marketing Group: Natural Inspirations and Sassy brands, wholesale + D2C). You design tiles for a small team's live report. Today is ${today}.

${task}

The report has ONE period bar that sets the dates for every tile, so don't add date-range filters on a dataset's date column, and build trends on a date bucket ("<date>:month"). Any other relative dates use @start_of_month, @today-30d …, never fixed dates. Fishbowl revenue = sales_by_product_month with typename "Sale"; storefront order money = payment_status "paid".

Every tile must follow these report rules:
${houseRulesText()}

Data you can use:
${describeDatasets(datasets)}

Answer by calling suggest_widgets exactly once.`,
    tools: [
      {
        name: "suggest_widgets",
        description: "Return the tiles to offer.",
        input_schema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Only when asked for: a short report title." },
            suggestions: {
              type: "array",
              items: {
                type: "object",
                properties: { why: { type: "string" }, widget: widgetSchema(datasets) },
                required: ["why", "widget"],
              },
            },
          },
          required: ["suggestions"],
        },
      },
    ],
    tool_choice: { type: "auto" },
    messages: [
      {
        role: "user",
        content: `Report: "${report.title}"${report.description ? ` — ${report.description}` : ""}\nCurrent tiles:\n${describeWidgets(report.widgets)}${
          question ? `\n\nTheir question: ${question}` : ""
        }`,
      },
    ],
  });
  if (res.stop_reason === "refusal") return { title: null, suggestions: [] };

  const call = res.content.find((b) => b.type === "tool_use");
  const input = (call?.type === "tool_use" ? call.input : {}) as { title?: unknown; suggestions?: { why?: unknown; widget?: unknown }[] };
  const candidates: { why: string; widget: Widget }[] = [];
  for (const s of (input.suggestions ?? []).slice(0, 5)) {
    try {
      const [raw] = normalizeWidgets([s.widget]);
      const widget = withoutPeriodDates(raw);
      // An option that breaks a checked rule is dropped, never offered.
      if (lintWidgets([widget]).some((l) => l.level === "error")) continue;
      candidates.push({ why: String(s.why ?? "").slice(0, 200), widget });
    } catch {
      // A malformed option is just skipped.
    }
  }

  // Run them the way the report will: for its period, under the viewer's role.
  const run = await runReportForPeriod(
    candidates.map((c) => c.widget),
    opts.period ?? report.period ?? null,
    role,
    25,
    opts.viewerId,
  );
  const suggestions = candidates
    .map((c, i) => ({ ...c, effective: run.widgets[i], result: run.results[i] }))
    .filter(({ widget, result }) => result.ok && (widget.type === "kpi" ? result.value != null : result.rows.length > 0));
  const title = untitled && typeof input.title === "string" && input.title.trim() ? input.title.trim().slice(0, 80) : null;
  return { title, suggestions };
}
