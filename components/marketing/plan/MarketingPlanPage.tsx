"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Globe,
  Loader2,
  Mail,
  Newspaper,
  RotateCcw,
  Search,
  Share2,
  Sparkles,
  Target,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { ListSkeleton } from "@/components/Skeletons";
import MultiSelectFilter from "@/components/customers/MultiSelectFilter";
import { openHelpAssistant } from "@/components/HelpAssistant";
import { supabaseBrowser } from "@/lib/supabase/browser";
import type { KeyDate, MarketingPlan, PlanItem, PlanKind } from "@/lib/marketingPlan";

/**
 * Monthly Plan — the month's marketing strategy on one page.
 *
 * Sage writes the plan with you (she reads the key dates, customer health and
 * what sells that month first), an owner or admin approves it, and each item
 * is then built as a draft and ticked off here. The page is the plan's home:
 * Sage keeps no chat history, so this is what she reads when you come back.
 */

type Payload = {
  ready: boolean;
  month: string;
  monthLabel: string;
  plan: MarketingPlan | null;
  keyDates: KeyDate[];
  canApprove: boolean;
};

const SECTIONS: { kind: PlanKind; label: string; icon: LucideIcon; build: string; empty: string }[] = [
  { kind: "email", label: "Email campaigns", icon: Mail, build: "Build the emails", empty: "No email campaigns in this plan." },
  { kind: "blog", label: "Blog posts", icon: Newspaper, build: "Draft the blog posts", empty: "No blog posts in this plan." },
  { kind: "social", label: "Social posts", icon: Share2, build: "Draft the social posts", empty: "No social posts in this plan." },
  { kind: "website", label: "Website changes", icon: Globe, build: "", empty: "No website changes in this plan." },
];

const AUDIENCE_LABEL: Record<string, string> = {
  current: "Current customers",
  at_risk: "At risk",
  churned: "Churned",
  everyone: "Everyone",
};

const AUDIENCE_CHIP: Record<string, string> = {
  current: "bg-emerald-50 text-emerald-700",
  at_risk: "bg-amber-50 text-amber-700",
  churned: "bg-rose-50 text-rose-700",
  everyone: "bg-gray-100 text-gray-600",
};

type ItemStatus = PlanItem["status"];
const STATUS_KEYS: ItemStatus[] = ["planned", "drafted", "done", "skipped"];
const STATUS_LABEL: Record<ItemStatus, string> = { planned: "Not started", drafted: "Draft ready", done: "Done", skipped: "Skipped" };
const AUDIENCE_KEYS = ["current", "at_risk", "churned", "everyone"];
const BRAND_KEYS = ["NI", "Sassy"];

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabaseBrowser().auth.getSession();
  const token = data.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}

const shortDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });
const weekday = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: "short" });

function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export default function MarketingPlanPage() {
  // YYYY-MM, or null = next month (the server resolves it).
  const [month, setMonth] = useState<string | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Each filter holds every choice ticked; none ticked means all.
  const [kindSel, setKindSel] = useState<PlanKind[]>([]);
  const [statusSel, setStatusSel] = useState<ItemStatus[]>([]);
  const [audienceSel, setAudienceSel] = useState<string[]>([]);
  const [brandSel, setBrandSel] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  // Deep link from Sage or the dashboard: /marketing/plan?month=YYYY-MM
  useEffect(() => {
    const m = new URLSearchParams(window.location.search).get("month");
    if (m && /^\d{4}-\d{2}$/.test(m)) setMonth(m);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/marketing/plan?month=${month ?? "next"}`, { headers: await authHeader(), cache: "no-store" });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `Failed (${res.status})`);
        return;
      }
      setData(json as Payload);
      setError(null);
    } catch {
      setError("Couldn't load the plan.");
    }
  }, [month]);

  useEffect(() => {
    setData(null);
    void load();
  }, [load]);

  // Sage saves and updates the plan from the chat, so keep the page current
  // without asking for a refresh.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 8000);
    return () => clearInterval(timer);
  }, [load]);

  async function patch(body: Record<string, unknown>, key: string) {
    if (!data) return;
    setBusy(key);
    try {
      const res = await fetch("/api/marketing/plan", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...(await authHeader()) },
        body: JSON.stringify({ month: data.month, ...body }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.plan) setData({ ...data, plan: json.plan });
      else setError(json?.error ?? "That didn't save.");
    } finally {
      setBusy(null);
    }
  }

  const plan = data?.plan ?? null;
  const label = data?.monthLabel ?? "";
  const monthName = label.split(" ")[0];
  const current = data?.month.slice(0, 7) ?? null;

  const progress = useMemo(() => {
    const items = (plan?.items ?? []).filter((i) => i.status !== "skipped");
    const moving = items.filter((i) => i.status !== "planned").length;
    return { total: items.length, moving, done: items.filter((i) => i.status === "done").length };
  }, [plan]);

  const ask = (q: string) => openHelpAssistant(q, { fresh: true });

  const allItems = plan?.items ?? [];
  const count = (fn: (i: PlanItem) => boolean) => allItems.filter(fn).length;
  // Kind picks which sections show; the rest narrow the items inside them.
  const itemFiltersOn = query.trim() !== "" || statusSel.length + audienceSel.length + brandSel.length > 0;
  const filtersOn = itemFiltersOn || kindSel.length > 0;
  const matches = (i: PlanItem) => {
    if (statusSel.length && !statusSel.includes(i.status)) return false;
    if (audienceSel.length && !(i.audience && audienceSel.includes(i.audience))) return false;
    // An item for both brands shows under either.
    if (brandSel.length && i.brand && i.brand !== "both" && !brandSel.includes(i.brand)) return false;
    const q = query.trim().toLowerCase();
    return !q || [i.title, i.detail].some((x) => x?.toLowerCase().includes(q));
  };
  const shownCount = allItems.filter((i) => (!kindSel.length || kindSel.includes(i.kind)) && matches(i)).length;
  function clearFilters() {
    setQuery("");
    setKindSel([]);
    setStatusSel([]);
    setAudienceSel([]);
    setBrandSel([]);
  }

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 px-4 py-6 md:px-8 md:py-8">
      <PageMeta title="Monthly Plan" description="The month's marketing plan: emails, blog, social and website, planned with Sage." />

      {/* Month + status */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1">
          <button
            onClick={() => current && setMonth(shiftMonth(`${current}-01`, -1))}
            aria-label="Previous month"
            className="glass-btn" style={{ paddingInline: "0.5rem" }}
          >
            <ChevronLeft size={16} />
          </button>
          <h2 className="min-w-[9.5rem] text-center text-lg font-semibold text-ink">{label || "…"}</h2>
          <button
            onClick={() => current && setMonth(shiftMonth(`${current}-01`, 1))}
            aria-label="Next month"
            className="glass-btn" style={{ paddingInline: "0.5rem" }}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        {plan ? (
          <span
            className={clsx(
              "rounded-full px-2.5 py-1 text-xs font-medium",
              plan.status === "approved" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800",
            )}
          >
            {plan.status === "approved"
              ? `Approved${plan.approved_by_name ? ` by ${plan.approved_by_name}` : ""}`
              : "Draft · waiting for approval"}
          </span>
        ) : null}

        {plan ? (
          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            <button
              onClick={() => ask(`I'd like to change the ${label} marketing plan.`)}
              className="glass-btn"
            >
              <Sparkles size={15} /> Change it with Sage
            </button>
            {plan.status === "draft" && data?.canApprove ? (
              <button
                onClick={() => void patch({ action: "approve" }, "approve")}
                disabled={busy === "approve"}
                className="glass-btn glass-btn-primary"
              >
                {busy === "approve" ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}
                Approve plan
              </button>
            ) : null}
            {plan.status === "approved" && data?.canApprove ? (
              <button
                onClick={() => void patch({ action: "reopen" }, "approve")}
                disabled={busy === "approve"}
                title="Send it back to draft"
                className="glass-btn"
              >
                <RotateCcw size={15} className="icon-spin" /> Reopen
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? <div className="glass-card px-4 py-3 text-sm text-red-700">{error}</div> : null}

      {!data ? (
        <ListSkeleton card rows={6} label="Loading the plan…" />
      ) : !data.ready ? (
        <div className="glass-card px-6 py-12 text-center">
          <CalendarDays size={24} className="mx-auto text-gray-300" />
          <h3 className="mt-3 text-sm font-medium text-gray-900">Monthly plans aren&apos;t switched on yet</h3>
          <p className="mx-auto mt-2 max-w-md text-sm text-gray-500">
            A database update is waiting to be applied (
            <code className="rounded bg-gray-100 px-1 py-0.5 text-[11px]">20261129050000_marketing_plans.sql</code>). Once it is, plans
            Sage writes are saved here.
          </p>
        </div>
      ) : !plan ? (
        <>
          <div className="glass-card px-6 py-12 text-center">
            <Sparkles size={26} className="mx-auto text-gray-300" />
            <h3 className="mt-3 text-base font-semibold text-gray-900">No plan for {label} yet</h3>
            <p className="mx-auto mt-1.5 max-w-lg text-sm text-gray-500">
              Sage looks at the key dates, who is current, at risk and churned, and what sold in {monthName} last year. Then she asks a few
              questions and writes a plan for email, blog, social and the website.
            </p>
            <button
              onClick={() => ask(`Let's plan our marketing for ${label}.`)}
              className="glass-btn glass-btn-primary mt-5"
            >
              <Sparkles size={15} /> Plan {monthName} with Sage
            </button>
          </div>
          <KeyDates dates={data.keyDates} monthName={monthName} />
        </>
      ) : (
        <>
          {/* Goal + progress */}
          <div className="glass-card p-5">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-800 text-white">
                <Target size={15} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-gray-500">This month&apos;s goal</p>
                <p className="mt-0.5 text-base font-semibold text-gray-900">{plan.goal || "No goal set"}</p>
                {plan.summary ? <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-gray-600">{plan.summary}</p> : null}
              </div>
            </div>
            {progress.total > 0 ? (
              <div className="mt-4">
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>
                    {progress.moving} of {progress.total} started · {progress.done} done
                  </span>
                  {plan.created_by_name ? <span>Planned by {plan.created_by_name} with Sage</span> : null}
                </div>
                <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-brand-900/10">
                  <div className="bg-emerald-500" style={{ width: `${(progress.done / progress.total) * 100}%` }} />
                  <div className="bg-sky-400" style={{ width: `${((progress.moving - progress.done) / progress.total) * 100}%` }} />
                </div>
              </div>
            ) : null}
          </div>

          <KeyDates dates={data.keyDates} monthName={monthName} />

          {/* Filters: which parts of the plan to show, and which items inside them */}
          {allItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[180px] max-w-[280px] flex-1">
                <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search the plan…"
                  aria-label="Search the plan"
                  className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
                />
              </div>
              <MultiSelectFilter
                selected={kindSel}
                onChange={(v) => setKindSel(SECTIONS.map((x) => x.kind).filter((k) => v.includes(k)))}
                options={SECTIONS.map((x) => ({ value: x.kind, label: `${x.label} (${count((i) => i.kind === x.kind)})` }))}
                placeholder="All kinds"
                searchPlaceholder="Type a kind of work…"
                noun="kinds"
                title="Filter by kind of work"
              />
              <MultiSelectFilter
                selected={statusSel}
                onChange={(v) => setStatusSel(STATUS_KEYS.filter((k) => v.includes(k)))}
                options={STATUS_KEYS.map((k) => ({ value: k, label: `${STATUS_LABEL[k]} (${count((i) => i.status === k)})` }))}
                placeholder="All statuses"
                searchPlaceholder="Type a status…"
                noun="statuses"
                title="Filter by how far along it is"
              />
              <MultiSelectFilter
                selected={audienceSel}
                onChange={(v) => setAudienceSel(AUDIENCE_KEYS.filter((k) => v.includes(k)))}
                options={AUDIENCE_KEYS.map((k) => ({ value: k, label: `${AUDIENCE_LABEL[k]} (${count((i) => i.audience === k)})` }))}
                placeholder="All customer groups"
                searchPlaceholder="Type a customer group…"
                noun="groups"
                title="Filter by who it is for"
              />
              <MultiSelectFilter
                selected={brandSel}
                onChange={(v) => setBrandSel(BRAND_KEYS.filter((k) => v.includes(k)))}
                options={[
                  { value: "NI", label: "Natural Inspirations" },
                  { value: "Sassy", label: "Sassy" },
                ]}
                placeholder="All brands"
                searchPlaceholder="Type a brand…"
                noun="brands"
                title="Filter by brand"
              />
              {filtersOn && (
                <>
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink"
                  >
                    <X size={12} /> Clear filters
                  </button>
                  <span className="text-xs text-ink-muted">
                    Showing {shownCount} of {allItems.length}
                  </span>
                </>
              )}
            </div>
          )}

          {filtersOn && shownCount === 0 && (
            <div className="glass-card px-6 py-10 text-center text-sm text-ink-muted">
              Nothing in this plan matches these filters.{" "}
              <button type="button" onClick={clearFilters} className="font-medium text-brand-700 hover:underline">
                Clear filters
              </button>
            </div>
          )}

          {SECTIONS.map((s) => {
            if (kindSel.length && !kindSel.includes(s.kind)) return null;
            const items = plan.items.filter((i) => i.kind === s.kind && matches(i)).sort((a, b) => (a.date ?? "9").localeCompare(b.date ?? "9"));
            const toBuild = items.filter((i) => i.status === "planned").length;
            const Icon = s.icon;
            // While filtering items, a section with no match just steps aside.
            if (itemFiltersOn && items.length === 0) return null;
            return (
              <section key={s.kind} className="glass-card overflow-hidden">
                <header className="glass-table-head flex items-center gap-2.5 px-5 py-3">
                  <Icon size={16} className="text-ink-subtle" />
                  <h3 className="text-sm font-semibold text-ink">{s.label}</h3>
                  <span className="rounded-full bg-brand-900/5 px-2 text-[11px] font-medium tabular-nums text-ink-muted">{items.length}</span>
                  {s.build && toBuild > 0 ? (
                    <button
                      onClick={() => ask(`${s.build} from the ${label} marketing plan.`)}
                      title="Sage builds each one as a draft and links it here. Nothing is sent or published."
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/90 bg-white/70 px-3 py-1.5 text-xs font-medium text-ink-secondary shadow-sm transition hover:bg-white"
                    >
                      <Sparkles size={12} /> {s.build} ({toBuild})
                    </button>
                  ) : s.kind === "website" && items.length > 0 ? (
                    <Link
                      href="/storefronts/website"
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/90 bg-white/70 px-3 py-1.5 text-xs font-medium text-ink-secondary shadow-sm transition hover:bg-white"
                    >
                      Open the website editor <ExternalLink size={11} />
                    </Link>
                  ) : null}
                </header>
                {items.length === 0 ? (
                  <p className="px-5 py-6 text-sm text-ink-muted">{s.empty}</p>
                ) : (
                  <ul className="divide-y divide-brand-900/5">
                    {items.map((it) => (
                      <ItemRow
                        key={it.id}
                        item={it}
                        busy={busy === it.id}
                        onStatus={(status) => void patch({ action: "item", item: { id: it.id, status } }, it.id)}
                        onRemove={() => void patch({ action: "item", item: { id: it.id, remove: true } }, it.id)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}

function KeyDates({ dates, monthName }: { dates: KeyDate[]; monthName: string }) {
  if (!dates.length) return null;
  return (
    <div className="glass-card px-5 py-4">
      <p className="mb-2.5 flex items-center gap-2 text-xs font-medium text-ink-muted">
        <CalendarDays size={14} /> Key dates in {monthName}
      </p>
      <div className="flex flex-wrap gap-2">
        {dates.map((d) => (
          <span
            key={`${d.date}-${d.name}`}
            title={d.note}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/70 px-2.5 py-1.5 text-xs text-ink-secondary ring-1 ring-brand-900/5"
          >
            <span className="font-semibold tabular-nums text-gray-900">{shortDate(d.date)}</span>
            {d.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function ItemRow({
  item,
  busy,
  onStatus,
  onRemove,
}: {
  item: PlanItem;
  busy: boolean;
  onStatus: (s: PlanItem["status"]) => void;
  onRemove: () => void;
}) {
  const done = item.status === "done";
  const skipped = item.status === "skipped";
  return (
    <li className={clsx("group flex items-start gap-3 px-5 py-3.5 transition-colors hover:bg-white/70", skipped && "opacity-50")}>
      <button
        onClick={() => onStatus(done ? (item.link ? "drafted" : "planned") : "done")}
        disabled={busy}
        aria-label={done ? "Mark not done" : "Mark done"}
        title={done ? "Mark not done" : "Mark done"}
        className={clsx(
          "mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full border transition",
          done ? "border-emerald-500 bg-emerald-500 text-white" : "border-gray-300 text-transparent hover:border-gray-500",
        )}
      >
        {busy ? <Loader2 size={11} className="animate-spin text-gray-400" /> : <Check size={12} />}
      </button>

      <div className="w-14 shrink-0 pt-0.5 text-xs">
        {item.date ? (
          <>
            <div className="font-semibold tabular-nums text-gray-900">{shortDate(item.date)}</div>
            <div className="text-gray-400">{weekday(item.date)}</div>
          </>
        ) : (
          <div className="text-gray-300">Any time</div>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <p className={clsx("text-sm font-medium text-gray-900", (done || skipped) && "line-through decoration-gray-300")}>{item.title}</p>
        {item.detail ? <p className="mt-0.5 text-[13px] leading-relaxed text-gray-600">{item.detail}</p> : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px]">
          {item.brand && item.brand !== "both" ? (
            <span
              className={clsx(
                "rounded px-1.5 py-0.5 font-semibold uppercase",
                item.brand === "NI" ? "bg-emerald-100 text-emerald-700" : "bg-pink-100 text-pink-700",
              )}
            >
              {item.brand}
            </span>
          ) : null}
          {item.audience ? (
            <span className={clsx("rounded px-1.5 py-0.5 font-medium", AUDIENCE_CHIP[item.audience])}>{AUDIENCE_LABEL[item.audience]}</span>
          ) : null}
          {item.channel && item.channel !== "both" ? (
            <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-600">{item.channel === "wholesale" ? "Wholesale" : "D2C"}</span>
          ) : null}
          {item.status === "drafted" ? <span className="rounded bg-sky-50 px-1.5 py-0.5 font-medium text-sky-700">Draft ready</span> : null}
          {done ? (
            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 font-medium text-emerald-700">
              <CheckCircle2 size={10} /> Done
            </span>
          ) : null}
          {skipped ? <span className="rounded bg-gray-100 px-1.5 py-0.5 font-medium text-gray-500">Skipped</span> : null}
          {item.link ? (
            <Link href={item.link} className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline">
              Open the draft <ExternalLink size={10} />
            </Link>
          ) : null}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
        <button
          onClick={() => onStatus(skipped ? "planned" : "skipped")}
          disabled={busy}
          className="rounded-lg px-2 py-1 text-[11px] font-medium text-ink-muted hover:bg-white hover:text-ink hover:shadow-sm"
        >
          {skipped ? "Restore" : "Skip"}
        </button>
        <button
          onClick={onRemove}
          disabled={busy}
          title="Remove from the plan"
          aria-label="Remove from the plan"
          className="rounded-lg p-1.5 text-gray-400 hover:bg-rose-50 hover:text-rose-600"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </li>
  );
}
