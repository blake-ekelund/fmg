import { DEFAULT_PRIORITY, flowKind, flowPriority } from "./overlap";

/**
 * Turning the answers Sage collects ("who is it for, what starts it, what
 * stops it, which emails, how far apart") into the rows an automation is made
 * of: its trigger_type + trigger_config and its steps' waits. Pure, so the
 * rules can be tested without a database; the Sage tool
 * (create_email_automation in lib/assistant/helpTools.ts) does the writing.
 *
 * The meaning of every trigger_config key is in app/api/cron/automations.
 */

export const AUTOMATION_STARTS = ["first_order", "last_order", "at_risk", "churned", "date", "manual"] as const;
export type AutomationStart = (typeof AUTOMATION_STARTS)[number];
export const AUTOMATION_REPEATS = ["none", "weekly", "monthly", "quarterly", "annually"] as const;
export type AutomationRepeat = (typeof AUTOMATION_REPEATS)[number];

export type AutomationAnswers = {
  brand: "ni" | "sassy" | "both";
  audience: "d2c" | "wholesale";
  starts: AutomationStart;
  /** Order starts: days after the order. */
  daysAfter?: number;
  /** Date start: YYYY-MM-DD. */
  startDate?: string;
  repeats?: AutomationRepeat;
  /** Also take in everyone who already qualifies, not only people who newly do. */
  includeBacklog?: boolean;
  stopOnOrder?: boolean;
  stopOnClick?: boolean;
  stopAfterDays?: number;
  /** Order starts: someone who orders again goes back to the first email. */
  restartOnReorder?: boolean;
  priority?: number;
  /** Days each email waits after the one before it (the first: after they enter). */
  waits: number[];
};

export type AutomationPlan = {
  trigger_type: "status_change" | "order_event" | "date" | "manual";
  trigger_config: Record<string, unknown>;
  /** One per email: days to wait after the email before it. */
  delays: number[];
  /** Plain-language lines for Sage to read back. */
  who: string;
  startsWhen: string;
  stopsWhen: string;
  /** Things the user should know that they didn't ask about. */
  notes: string[];
};

const BRAND_NAME = { ni: "Natural Inspirations", sassy: "Sassy" } as const;
/** inventory_products.brand, which the D2C brand filter matches on. */
const BRAND_KEY = { ni: "NI", sassy: "Sassy" } as const;

const whole = (v: unknown, min: number, max: number): number | null => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : null;
};
const days = (n: number) => (n === 1 ? "1 day" : `${n} days`);

/** Throws an Error written for the user when the answers can't make an automation. */
export function planAutomation(a: AutomationAnswers): AutomationPlan {
  if (!a.waits.length) throw new Error("An automation needs at least one email.");
  const delays = a.waits.map((w) => whole(w, 0, 365) ?? 0);
  const notes: string[] = [];
  const cfg: Record<string, unknown> = { audience: a.audience };
  const people = a.audience === "wholesale" ? "wholesale buyers" : "shoppers";

  // ── Who ──
  let who = a.audience === "wholesale" ? "Wholesale buyers" : "Retail shoppers";
  if (a.brand !== "both") {
    if (a.audience === "d2c") {
      cfg.brand = BRAND_KEY[a.brand];
      who = `Retail shoppers who have bought ${BRAND_NAME[a.brand]}`;
    } else {
      notes.push(
        `Wholesale buyers can't be narrowed to one brand: every wholesale buyer who qualifies gets these ${BRAND_NAME[a.brand]} emails, whichever brand they carry.`,
      );
    }
  }

  // ── Starts ──
  let trigger_type: AutomationPlan["trigger_type"];
  let startsWhen: string;
  if (a.starts === "first_order" || a.starts === "last_order") {
    trigger_type = "order_event";
    const after = whole(a.daysAfter, 0, 730) ?? (a.starts === "first_order" ? 1 : 30);
    cfg.order_event_type = a.starts === "first_order" ? "first" : "last";
    cfg.days_after = after;
    // How far back to look for people who qualify. A week covers a missed
    // daily run; nobody is enrolled twice either way.
    cfg.lookback_days = a.includeBacklog ? 90 : 7;
    const which = a.starts === "first_order" ? "first order" : "most recent order";
    startsWhen = after === 0 ? `The day of their ${which}` : `${days(after)} after their ${which}`;
    if (a.includeBacklog) notes.push(`When it is turned on it also takes in ${people} whose ${which} was up to 90 days before that point, not only new ones.`);
    if (a.restartOnReorder) {
      cfg.reenroll_on_new_order = true;
      notes.push("Someone who orders again goes back to the first email.");
    }
  } else if (a.starts === "at_risk" || a.starts === "churned") {
    trigger_type = "status_change";
    cfg.status_target = a.starts;
    cfg.lookback_days = a.includeBacklog ? 0 : 30;
    startsWhen = a.starts === "at_risk" ? "When they become at risk (no order for a while)" : "When they are counted as lost";
    notes.push(
      a.includeBacklog
        ? `When it is turned on it takes in EVERY ${a.starts === "at_risk" ? "at-risk" : "lost"} customer at once, which can be a lot of people on the first day.`
        : `It takes in ${people} who became ${a.starts === "at_risk" ? "at risk" : "lost"} in the last 30 days and everyone who does from then on, not the whole backlog.`,
    );
  } else if (a.starts === "date") {
    trigger_type = "date";
    if (!a.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(a.startDate)) throw new Error("A dated automation needs its date (year-month-day).");
    cfg.scheduled_at = a.startDate;
    cfg.recurring = a.repeats && AUTOMATION_REPEATS.includes(a.repeats) ? a.repeats : "none";
    startsWhen = `On ${a.startDate}${cfg.recurring !== "none" ? `, repeating ${cfg.recurring}` : ""}`;
    notes.push(`On that date it goes to every one of these ${people}, so check the "Who" card for the number before turning it on.`);
  } else {
    trigger_type = "manual";
    startsWhen = "Only when someone adds people by hand";
  }

  // ── Stops ──
  const stops: string[] = [];
  const stopOnOrder = a.stopOnOrder ?? trigger_type !== "date";
  if (stopOnOrder) {
    cfg.exit_on_order = true;
    stops.push("they place an order");
  }
  if (a.stopOnClick) {
    cfg.exit_on_click = true;
    stops.push("they click a link in one of the emails");
  }
  const stopAfter = whole(a.stopAfterDays, 1, 730);
  if (stopAfter) {
    cfg.exit_after_days = stopAfter;
    stops.push(`${days(stopAfter)} pass with no response`);
  }
  const stopsWhen = stops.length ? `When ${stops.join(", or ")}; otherwise after the last email` : "After the last email";

  // ── Overlap ──
  if (flowKind(trigger_type, cfg) === "journey") {
    cfg.flow_kind = "journey";
    cfg.priority = whole(a.priority, 1, 10) ?? DEFAULT_PRIORITY;
  }

  return { trigger_type, trigger_config: cfg, delays, who, startsWhen, stopsWhen, notes };
}

/** "Day 0", "Day 4"… counted from when someone enters, for the read-back. */
export function sendDays(delays: number[]): number[] {
  let day = 0;
  return delays.map((d) => (day += d));
}

type OtherAutomation = { id: string; name: string; enabled: boolean; trigger_type: string; trigger_config: Record<string, unknown> | null };

/**
 * The other journeys that reach the same kind of customer, and what happens
 * when one person is in both: the higher priority (lower number) goes first
 * and the other waits.
 */
export function overlapsWith(plan: AutomationPlan, others: OtherAutomation[]): { name: string; live: boolean; priority: number; effect: string }[] {
  if (flowKind(plan.trigger_type, plan.trigger_config) !== "journey") return [];
  const mine = flowPriority(plan.trigger_config);
  const audience = plan.trigger_config.audience;
  return others
    .filter((o) => flowKind(o.trigger_type, o.trigger_config) === "journey")
    .filter((o) => {
      const aud = o.trigger_config?.audience ?? "d2c";
      return aud === audience || aud === "both";
    })
    .map((o) => {
      const theirs = flowPriority(o.trigger_config);
      return {
        name: o.name,
        live: o.enabled,
        priority: theirs,
        effect:
          theirs < mine
            ? "goes first; this one waits for anyone who is in it"
            : theirs > mine
              ? "is paused for anyone who enters this one, then picks up where it left off"
              : "same priority: whichever the person is already in carries on, the other waits",
      };
    })
    .sort((x, y) => x.priority - y.priority);
}
