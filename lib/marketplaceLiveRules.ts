/**
 * Marketplace listings, phase 5: which live fields may be sent on their own
 * after a save, and which are held for a person. Pure: no network, no database.
 *
 * A field is live on a site once someone has pushed it there by hand. A live
 * field is sent automatically ONLY when all of this holds:
 *   - the ordinary push rules allow it (limits, price checks);
 *   - it carries no warning (a price moving 40% or more waits for a person);
 *   - the site still holds what FMG last sent. If it holds something else,
 *     someone edited the listing there, and we never overwrite that unasked.
 * Anything else is HELD with the reason, and stays held until a person pushes
 * it by hand or the two come back in step.
 */
import { landed, selectionProblem, type PlanLine, type PushField } from "@/lib/marketplacePushRules";

export type LiveField = { field: PushField; lastValue: string | number | null };

export type LiveDecision = {
  /** Sent now. */
  send: PushField[];
  /** Not sent, with why. */
  holds: { field: PushField; label: string; reason: string }[];
  /** Already in step with FMG: nothing to do, and any earlier hold is over. */
  settled: PushField[];
};

export function decideLive(siteName: string, lines: PlanLine[], live: LiveField[]): LiveDecision {
  const out: LiveDecision = { send: [], holds: [], settled: [] };
  for (const l of live) {
    const line = lines.find((x) => x.field === l.field);
    // A field this site doesn't take (no line) is simply not live there.
    if (!line) continue;
    const hold = (reason: string) => out.holds.push({ field: line.field, label: line.label, reason });
    if (line.action === "same") out.settled.push(line.field);
    else if (line.action === "skip") hold(line.reason ?? "FMG has no value for this, so the listing was left as it is.");
    else if (line.action === "blocked") hold(line.reason ?? "This can't be pushed.");
    else if (line.warning) hold(line.warning);
    else if (!landed(line, l.lastValue, line.from)) {
      hold(`Someone changed this on ${siteName} since FMG last sent it, so it wasn't overwritten. Push it by hand to replace what is there.`);
    } else out.send.push(line.field);
  }
  // Prices are judged together (wholesale must stay below retail).
  const problem = out.send.length ? selectionProblem(lines, out.send) : null;
  if (problem) {
    // Everything in `send` is an allowed change, so the only problem left is the price pair.
    const prices: PushField[] = out.send.filter((f) => f === "wholesale" || f === "retail");
    for (const f of prices) {
      const line = lines.find((x) => x.field === f)!;
      out.holds.push({ field: f, label: line.label, reason: problem });
    }
    out.send = out.send.filter((f) => !prices.includes(f));
  }
  return out;
}
