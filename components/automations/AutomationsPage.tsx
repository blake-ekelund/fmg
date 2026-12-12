"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Plus,
  Zap,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Search,
  X,
} from "lucide-react";
import clsx from "clsx";
import { supabaseBrowser } from "@/lib/supabase/browser";
import AutomationEditor from "./AutomationEditor";
import SendingLimits from "./SendingLimits";
import { flowKind, flowPriority } from "@/lib/automations/overlap";
import PageMeta from "@/components/PageMeta";
import { listPageCls } from "@/components/listPage";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import { ListSkeleton } from "@/components/Skeletons";

type Automation = {
  id: string;
  name: string;
  description: string | null;
  enabled: boolean;
  trigger_type: "status_change" | "order_event" | "date" | "manual";
  trigger_config: Record<string, unknown>;
  sender_user_id: string | null;
  step_count: number;
  enrollment_count: number;
  /** Enrollments still moving through the sequence. */
  active_count: number;
  /** Enrollments that reached the end. */
  completed_count: number;
  updated_at: string;
};

type StatusKey = "live" | "paused";
type AudienceKey = "wholesale" | "d2c" | "both";
type TriggerKey = Automation["trigger_type"];
const STATUS_KEYS: StatusKey[] = ["live", "paused"];
const AUDIENCE_KEYS: AudienceKey[] = ["wholesale", "d2c", "both"];
const AUDIENCE_LABEL: Record<AudienceKey, string> = { wholesale: "Wholesale", d2c: "D2C", both: "All customers" };
const TRIGGER_KEYS: TriggerKey[] = ["status_change", "order_event", "date", "manual"];
const TRIGGER_LABEL: Record<TriggerKey, string> = {
  status_change: "Customer goes quiet",
  order_event: "After an order",
  date: "On a date",
  manual: "Added by hand",
};
/** Who an automation emails; D2C when nothing is set, as the card's summary reads it. */
function audienceOf(a: Automation): AudienceKey {
  const aud = (a.trigger_config as Record<string, unknown> | undefined)?.audience;
  return aud === "wholesale" || aud === "both" ? aud : "d2c";
}

async function authHeader(): Promise<Record<string, string>> {
  const sb = supabaseBrowser();
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export default function AutomationsPage() {
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // Each filter holds every choice ticked; none ticked means all.
  const [status, setStatus] = useState<StatusKey[]>([]);
  const [audience, setAudience] = useState<AudienceKey[]>([]);
  const [trigger, setTrigger] = useState<TriggerKey[]>([]);

  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/automations", { headers: await authHeader() });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      setAutomations(json.automations as Automation[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      await reload();
      if (!cancelled) setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [reload]);

  /* A link to one automation (/automations?open=<id>, as Sage gives after
     building one) opens that card once the list has loaded. */
  useEffect(() => {
    if (loading) return;
    const wanted = new URLSearchParams(window.location.search).get("open");
    if (wanted && automations.some((a) => a.id === wanted)) setActiveId((cur) => cur ?? wanted);
    // Only when the list first arrives: later reloads must not reopen a card the user closed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  /* No auto-select: cards start collapsed so the page opens on the full
     roster and its stats. The old two-pane layout had to auto-pick something
     or the right pane sat empty. */

  async function createNew() {
    setError(null);
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({
        /* Must be one of the trigger types the editor and the cron runner both
           understand. This previously created 'd2c_at_risk' — a leftover from
           automations_v2 — which no trigger pill matched, rendered a blank
           "when to enroll" sentence, and made findTriggerCandidates() return
           zero candidates, so a brand-new automation could be switched Live and
           silently enroll nobody. */
        name: "New automation",
        trigger_type: "status_change",
        trigger_config: {
          audience: "wholesale",
          status_target: "at_risk",
          lookback_days: 30,
        },
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json?.error ?? `Create failed (${res.status})`);
      return;
    }
    await reload();
    setActiveId(json.automation.id); // expand the new card straight away
  }

  const liveCount = automations.filter((a) => a.enabled).length;

  const filtered = automations.filter((a) => {
    if (status.length && !status.includes(a.enabled ? "live" : "paused")) return false;
    if (audience.length && !audience.includes(audienceOf(a))) return false;
    if (trigger.length && !trigger.includes(a.trigger_type)) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return `${a.name} ${plainDescription(a)}`.toLowerCase().includes(q);
  });

  const count = (fn: (a: Automation) => boolean) => automations.filter(fn).length;
  const filtersOn = query.trim() !== "" || status.length + audience.length + trigger.length > 0;
  function clearFilters() {
    setQuery("");
    setStatus([]);
    setAudience([]);
    setTrigger([]);
  }

  return (
    <div className={listPageCls}>
      <PageMeta
        title="Automations"
        description="Triggered email sequences; runs twice daily, 7:45am and 3:45pm Eastern."
      />

      {/* Single-row toolbar, every control the same glass and height */}
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[200px] max-w-[320px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search automations…"
            aria-label="Search automations"
            className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
          />
        </div>
        <MultiSelectFilter
          selected={status}
          onChange={(v) => setStatus(STATUS_KEYS.filter((k) => v.includes(k)))}
          options={[
            { value: "live", label: `Live (${liveCount})` },
            { value: "paused", label: `Paused (${automations.length - liveCount})` },
          ]}
          placeholder="All statuses"
          searchPlaceholder="Type a status…"
          noun="statuses"
          title="Filter by status"
        />
        <MultiSelectFilter
          selected={audience}
          onChange={(v) => setAudience(AUDIENCE_KEYS.filter((k) => v.includes(k)))}
          options={AUDIENCE_KEYS.map((k) => ({ value: k, label: `${AUDIENCE_LABEL[k]} (${count((a) => audienceOf(a) === k)})` }))}
          placeholder="Everyone"
          searchPlaceholder="Type an audience…"
          noun="audiences"
          title="Filter by who it emails"
        />
        <MultiSelectFilter
          selected={trigger}
          onChange={(v) => setTrigger(TRIGGER_KEYS.filter((k) => v.includes(k)))}
          options={TRIGGER_KEYS.map((k) => ({ value: k, label: `${TRIGGER_LABEL[k]} (${count((a) => a.trigger_type === k)})` }))}
          placeholder="Any start"
          searchPlaceholder="Type how it starts…"
          noun="starts"
          title="Filter by what starts it"
        />
        {filtersOn && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
          >
            <X size={12} /> Clear filters
          </button>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2.5">
          <SendingLimits />
          <button type="button" onClick={createNew} className="glass-btn glass-btn-primary">
            <Plus size={15} className="icon-turn" />
            New automation
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-critical/20 bg-critical-soft px-3 py-2 text-[11px] text-critical inline-flex items-start gap-2">
          <AlertTriangle size={13} className="mt-px shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {banner && (
        <div className="rounded-lg border border-positive/20 bg-positive-soft px-3 py-2 text-[11px] text-positive inline-flex items-center gap-2">
          <CheckCircle2 size={13} />
          {banner}
        </div>
      )}

      {/* One card per automation, expanding in place. Replaces the list +
          detail split: every automation stays visible with its own stats, and
          there is no separate mobile master/detail mode to maintain. */}
      {loading ? (
        <ListSkeleton card rows={5} label="Loading automations…" />
      ) : automations.length === 0 ? (
        <div className="glass-card px-4 py-14 text-center">
          <Zap size={24} className="mx-auto text-ink-subtle mb-2" />
          <div className="text-xs font-medium text-ink-secondary">No automations yet</div>
          <p className="text-[11px] text-ink-muted mt-1">
            Click <span className="font-medium">New automation</span> to create one.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((a) => {
            const open = activeId === a.id;
            const inert = a.enabled && a.step_count === 0;
            return (
              <div
                key={a.id}
                className={clsx("glass-card overflow-hidden", open && "ring-2 ring-brand-400/50")}
              >
                {/* Card head — always visible summary */}
                <button
                  onClick={() => setActiveId(open ? null : a.id)}
                  aria-expanded={open}
                  className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition hover:bg-white/70"
                >
                  <span
                    className={clsx(
                      "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                      a.enabled ? "bg-positive-soft text-positive" : "bg-surface-sunken text-ink-muted",
                    )}
                  >
                    <Zap size={13} />
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-xs font-medium text-ink">{a.name}</span>
                      <span
                        className={clsx(
                          "inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[10px] font-medium",
                          a.enabled
                            ? "bg-positive-soft text-positive"
                            : "bg-surface-sunken text-ink-muted",
                        )}
                      >
                        {a.enabled ? "Live" : "Paused"}
                      </span>
                      <span
                        className="inline-flex shrink-0 items-center rounded-full bg-surface-sunken px-1.5 py-0.5 text-[10px] font-medium text-ink-muted"
                        title={flowKind(a.trigger_type, a.trigger_config) === "journey" ? "Journey: one at a time, higher priority wins" : "One-off: can overlap other flows"}
                      >
                        {flowKind(a.trigger_type, a.trigger_config) === "journey" ? `Priority ${flowPriority(a.trigger_config)}` : "One-off"}
                      </span>
                      {inert && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-warning-soft px-1 py-0.5 text-[10px] font-medium text-warning">
                          <AlertTriangle size={8} /> No emails
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 block truncate text-[11px] text-ink-muted">
                      {plainDescription(a)}
                    </span>
                  </span>

                  {/* Stats — the workflows cards had these, but hardcoded to
                      zero. These are the real enrollment numbers. */}
                  <span className="hidden shrink-0 items-center gap-4 sm:flex">
                    <Stat label="In flow" value={a.active_count} />
                    <Stat label="Completed" value={a.completed_count} />
                    <Stat label="Steps" value={a.step_count} />
                  </span>

                  <ChevronDown
                    size={14}
                    className={clsx(
                      "shrink-0 text-ink-subtle transition-transform",
                      open && "rotate-180",
                    )}
                  />
                </button>

                {open && (
                  <div className="border-t border-brand-900/10 bg-white/60">
                    <AutomationEditor
                      key={a.id}
                      automationId={a.id}
                      onChanged={async () => {
                        await reload();
                      }}
                      onDeleted={async () => {
                        await reload();
                        setActiveId(null);
                        setBanner("Automation deleted.");
                        setTimeout(() => setBanner(null), 2500);
                      }}
                    />
                  </div>
                )}
              </div>
            );
          })}

          {filtered.length === 0 && (
            <div className="glass-card px-4 py-10 text-center text-[11px] text-ink-muted">
              No automations match these filters.{" "}
              <button type="button" onClick={clearFilters} className="font-medium text-brand-700 hover:underline">
                Clear filters
              </button>
            </div>
          )}
        </div>
      )}

      {!loading && automations.length > 0 && (
        <div className="text-xs text-ink-muted">
          Showing {filtered.length} of {automations.length} automations
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <span className="flex flex-col items-end leading-tight">
      <span className="text-xs font-semibold tabular-nums text-ink">{value}</span>
      <span className="text-[10px] uppercase tracking-wider text-ink-subtle">{label}</span>
    </span>
  );
}

function plainDescription(a: Automation): string {
  const steps = a.step_count;
  const stepPart =
    steps === 0 ? "no emails yet" : `${steps} email${steps === 1 ? "" : "s"}`;
  const cfg = a.trigger_config as Record<string, unknown> | undefined;
  const audienceLabel = audienceText((cfg?.audience as string) ?? "d2c");

  switch (a.trigger_type) {
    case "status_change": {
      const target = (cfg?.status_target as string) ?? "at_risk";
      const label = target === "churned" ? "Churned" : "At Risk";
      return `${audienceLabel} → becomes ${label} · ${stepPart}`;
    }
    case "order_event": {
      const subtype = (cfg?.order_event_type as string) ?? "first";
      const daysAfter = cfg?.days_after as number | undefined;
      const which = subtype === "last" ? "last order" : "first order";
      return `${audienceLabel} → ${prettyDays(daysAfter)} after ${which} · ${stepPart}`;
    }
    case "date": {
      const date = cfg?.scheduled_at as string | undefined;
      const recurring = (cfg?.recurring as string) ?? "none";
      const dateLabel = date
        ? new Date(date + "T00:00:00Z").toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })
        : "(no date set)";
      const recurLabel =
        recurring === "weekly"
          ? "weekly"
          : recurring === "monthly"
            ? "monthly"
            : recurring === "quarterly"
              ? "quarterly"
              : recurring === "annually"
                ? "yearly"
                : "one-time";
      return `${audienceLabel} → ${recurLabel}, starting ${dateLabel} · ${stepPart}`;
    }
    case "manual":
      return `${audienceLabel} → manually added · ${stepPart}`;
    default:
      return stepPart;
  }
}

function audienceText(aud: string): string {
  if (aud === "wholesale") return "Wholesale";
  if (aud === "both") return "All customers";
  return "D2C";
}

function prettyDays(d: number | undefined): string {
  if (!d) return "180 days";
  if (d === 365) return "1 year";
  if (d === 180) return "6 months";
  if (d === 90) return "3 months";
  if (d === 30) return "30 days";
  return `${d} days`;
}
