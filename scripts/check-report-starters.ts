/**
 * Check every starter report (lib/reports/starters.ts): it must pass the house
 * rules and every widget must run on real data without an error.
 *
 *   npx tsx --env-file=.env.local scripts/check-report-starters.ts
 *
 * Read-only. Exits 1 if any starter has a rule error or a failing widget.
 */
import { STARTERS } from "../lib/reports/starters";
import { normalizeWidgets, runReportForPeriod } from "../lib/reports/run";
import { lintWidgets } from "../lib/reports/rules";

async function main() {
  let bad = 0;
  for (const s of STARTERS) {
    const widgets = normalizeWidgets(s.widgets);
    const lint = lintWidgets(widgets);
    const run = await runReportForPeriod(widgets, s.period, "owner");
    console.log(`\n${s.title}  [${run.period.label}]${run.note ? "  NOTE: " + run.note : ""}`);
    for (const l of lint) {
      console.log(`  ${l.level.toUpperCase()} ${l.widget}: ${l.message}`);
      if (l.level === "error") bad++;
    }
    widgets.forEach((w, i) => {
      const r = run.results[i];
      if (!r.ok) {
        bad++;
        console.log(`  FAIL  ${w.type.padEnd(5)} ${w.title}: ${r.error}`);
      } else if (w.type === "kpi") {
        console.log(`  ok    kpi   ${w.title}: ${r.value}${r.compare != null ? ` (vs ${r.compare})` : ""}`);
      } else {
        console.log(`  ok    ${w.type.padEnd(5)} ${w.title}: ${r.rows.length} rows${r.rows.length === 0 ? "  <-- EMPTY" : ""}`);
      }
    });
  }
  if (bad) {
    console.log(`\n${bad} problem(s).`);
    process.exit(1);
  }
  console.log("\nAll starters pass.");
}
void main();
