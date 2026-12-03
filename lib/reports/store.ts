import { NextResponse } from "next/server";
import type { UserRole } from "@/components/UserContext";
import { getAllowedPaths } from "@/components/navConfig";
import { requireInternalUser, type AuthProfile } from "@/lib/email/server-auth";
import { supabaseServer } from "@/lib/supabaseServer";
import { normalizeWidgets } from "./run";
import { normalizePeriod } from "./reportPeriod";
import { nextRunAt, normalizeSchedule } from "./schedule";
import { AUDIENCES, type Report, type Schedule } from "./types";

/* custom_reports reads/writes (service role). Reports are shared with all
   internal staff — it's a small team — but every view re-runs the queries
   under the viewer's role. Only the creator or an owner/admin edits one. */

const BASE_COLS =
  "id, owner_id, title, description, widgets, schedule, schedule_enabled, next_run_at, last_run_at, last_run_status, last_run_error, created_at, updated_at";
const COLS = `${BASE_COLS}, period`;
const DRAFT_COLS = `${COLS}, is_draft`;

/* custom_reports.is_draft arrives with migration 20261129020000 — until then
   there are no previews: reads drop the column and new reports save directly. */
const noDraftColumn = (error: { message?: string; code?: string } | null) => !!error && /is_draft/.test(error.message ?? "");

/** How long an unsaved preview is kept. */
const DRAFT_DAYS = 7;

/* custom_reports.period arrives with migration 20261102000000 — until then
   reads fall back to the columns without it (reports run month to date). */
const noPeriodColumn = (error: { message?: string; code?: string } | null) =>
  !!error && (error.code === "42703" || /period/.test(error.message ?? "")) && !/custom_reports"? does not exist/.test(error.message ?? "");

/** Route guard: internal staff whose role can open /reports. Returns the user or a 401/403 response. */
export async function requireReportsUser(request: Request): Promise<{ user: AuthProfile & { role: UserRole } } | { res: NextResponse }> {
  const user = await requireInternalUser(request);
  if (!user) return { res: NextResponse.json({ error: "Not authenticated" }, { status: 401 }) };
  const role = user.access as UserRole;
  if (!getAllowedPaths(role).includes("/reports")) return { res: NextResponse.json({ error: "Your account doesn't include Reports." }, { status: 403 }) };
  return { user: { ...user, role } };
}

export const isUuid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

export function reportsReady(error: { message?: string; code?: string } | null): boolean {
  return !(error && (error.code === "42P01" || /custom_reports/.test(error.message ?? "")));
}

async function ownerNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data } = await supabaseServer.from("profiles").select("id, first_name, email").in("id", ids);
  return new Map(
    ((data ?? []) as { id: string; first_name: string | null; email: string | null }[]).map((p) => [
      p.id,
      p.first_name?.trim() || p.email?.split("@")[0] || "Someone",
    ]),
  );
}

export type Viewer = { id: string; access: string | null };

/**
 * Whether someone can open a report: a draft is its creator's alone; once
 * published, its audience decides (editors can always open what they edit,
 * except someone else's "just me" report).
 */
export function canView(report: Report, viewer: Viewer): boolean {
  if (report.owner_id === viewer.id) return true;
  if (report.is_draft) return false;
  const audience = report.audience ?? "team";
  if (audience === "private") return false;
  if (canEdit(report, viewer)) return true;
  if (audience === "roles") return !!viewer.access && (report.audience_roles ?? []).includes(viewer.access);
  return true;
}

/** What an editor sees: the published report with their unpublished changes laid over it. */
export function withPending(report: Report, viewer: Viewer): Report {
  if (!report.pending || !canEdit(report, viewer)) return report;
  const p = report.pending;
  return {
    ...report,
    ...(p.title !== undefined ? { title: p.title } : {}),
    ...(p.description !== undefined ? { description: p.description } : {}),
    ...(p.widgets !== undefined ? { widgets: p.widgets } : {}),
    ...(p.period !== undefined ? { period: p.period } : {}),
    has_pending: true,
  };
}

/* Columns arrive by migration; read the newest set that exists. */
const PUBLISH_COLS = `${DRAFT_COLS}, audience, audience_roles, pending, published_at`;
const COL_SETS = [PUBLISH_COLS, DRAFT_COLS, COLS, BASE_COLS];
const missingColumn = (e: { message?: string; code?: string } | null) =>
  !!e && (e.code === "42703" || noDraftColumn(e) || /column .* does not exist|audience|pending|published_at/.test(e.message ?? "")) && reportsReady(e);

async function selectWithFallback<T>(run: (cols: string) => PromiseLike<{ data: T; error: { message?: string; code?: string } | null }>) {
  let last: { data: T; error: { message?: string; code?: string } | null } | null = null;
  for (const cols of COL_SETS) {
    last = await run(cols);
    if (!missingColumn(last.error) && !(last.error && noPeriodColumn(last.error))) return { ...last, cols };
  }
  return { ...last!, cols: BASE_COLS };
}

/** Every report the viewer can open, plus their own unsaved previews. */
export async function listReports(viewer?: Viewer): Promise<{ ready: boolean; items: Report[] }> {
  const { data, error, cols } = await selectWithFallback((c) =>
    supabaseServer.from("custom_reports").select(c).order("updated_at", { ascending: false }).limit(200),
  );
  if (error) {
    if (!reportsReady(error)) return { ready: false, items: [] };
    throw new Error(error.message);
  }
  if (cols.includes("is_draft")) {
    // Previews nobody saved: clear them out once they're a week old.
    const cutoff = new Date(Date.now() - DRAFT_DAYS * 86_400_000).toISOString();
    void supabaseServer.from("custom_reports").delete().eq("is_draft", true).lt("updated_at", cutoff).then(() => undefined);
  }
  const rows = ((data ?? []) as unknown as Report[])
    .filter((r) => (viewer ? canView(r, viewer) : !r.is_draft))
    .map((r) => (viewer ? withPending(r, viewer) : r));
  const names = await ownerNames([...new Set(rows.map((r) => r.owner_id))]);
  return { ready: true, items: rows.map((r) => ({ ...r, owner_name: names.get(r.owner_id) ?? null })) };
}

/** A report as stored (the published version). Check canView before showing it. */
export async function getReport(id: string): Promise<Report | null> {
  const { data, error } = await selectWithFallback((c) => supabaseServer.from("custom_reports").select(c).eq("id", id).maybeSingle());
  if (error) throw new Error(reportsReady(error) ? error.message : "Reports aren't set up yet (database migration pending).");
  if (!data) return null;
  const r = data as unknown as Report;
  const names = await ownerNames([r.owner_id]);
  return { ...r, owner_name: names.get(r.owner_id) ?? null };
}

export function canEdit(report: Pick<Report, "owner_id">, user: { id: string; access: string | null }): boolean {
  return report.owner_id === user.id || user.access === "owner" || user.access === "admin";
}

/** Team members a schedule can go to (the page's recipient picker). */
export async function teamMembers(): Promise<{ name: string; email: string }[]> {
  const { data } = await supabaseServer.from("profiles").select("first_name, email, access");
  return ((data ?? []) as { first_name: string | null; email: string | null; access: string | null }[])
    .filter((p) => p.email && p.access && p.access !== "rep")
    .map((p) => ({ name: p.first_name?.trim() || p.email!.split("@")[0], email: p.email!.trim().toLowerCase() }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Internal staff emails — scheduled reports only ever go to these. */
export async function internalEmails(): Promise<Set<string>> {
  const { data } = await supabaseServer.from("profiles").select("email, access");
  return new Set(
    ((data ?? []) as { email: string | null; access: string | null }[])
      .filter((p) => p.email && p.access && p.access !== "rep")
      .map((p) => p.email!.trim().toLowerCase()),
  );
}

/**
 * Recipients as Sage or the page gives them — emails, team first names, or
 * "me" — → staff emails. Throws naming anyone who isn't on the team.
 */
export async function resolveRecipients(list: unknown, meId: string): Promise<string[]> {
  if (!Array.isArray(list)) return [];
  const { data } = await supabaseServer.from("profiles").select("id, first_name, email, access");
  const team = ((data ?? []) as { id: string; first_name: string | null; email: string | null; access: string | null }[]).filter(
    (p) => p.email && p.access && p.access !== "rep",
  );
  const out: string[] = [];
  const unknown: string[] = [];
  for (const raw of list) {
    const v = String(raw).trim();
    const lower = v.toLowerCase();
    const hit =
      lower === "me"
        ? team.find((p) => p.id === meId)
        : lower.includes("@")
          ? team.find((p) => p.email!.toLowerCase() === lower)
          : team.find((p) => p.first_name?.trim().toLowerCase() === lower);
    if (hit) out.push(hit.email!.toLowerCase());
    else if (v) unknown.push(v);
  }
  if (unknown.length) {
    const names = team.map((p) => p.first_name?.trim()).filter(Boolean).join(", ");
    throw new Error(`Scheduled reports only go to FMG team members. Not on the team: ${unknown.join(", ")}. Team: ${names}.`);
  }
  return [...new Set(out)];
}

/** Schedule + enabled → the columns to write (validates recipients are staff). */
export async function scheduleColumns(rawSchedule: unknown, enabled: boolean) {
  if (rawSchedule === null) return { schedule: null, schedule_enabled: false, next_run_at: null };
  const schedule: Schedule = normalizeSchedule(rawSchedule);
  const staff = await internalEmails();
  const outside = schedule.recipients.filter((e) => !staff.has(e));
  if (outside.length) {
    throw new Error(`Scheduled reports can only go to FMG team members. Not on the team: ${outside.join(", ")}.`);
  }
  return { schedule, schedule_enabled: enabled, next_run_at: enabled ? nextRunAt(schedule).toISOString() : null };
}

export type ReportInput = {
  title?: unknown;
  description?: unknown;
  widgets?: unknown;
  period?: unknown;
  schedule?: unknown;
  schedule_enabled?: unknown;
  /** Create: true opens it as an unsaved preview. Update: is_draft false = Save. */
  draft?: unknown;
  is_draft?: unknown;
  /** Update: publish a draft, or publish a published report's pending changes. */
  publish?: unknown;
  /** Update: throw away a published report's pending changes. */
  discard_pending?: unknown;
  audience?: unknown;
  audience_roles?: unknown;
};

const PUBLISH_MIGRATION = "Publishing needs a database update (migration 20261202030000). Ask Blake to push it.";

/** Validate an audience; "roles" needs at least one role. */
function readAudience(audience: unknown, roles: unknown): { audience: string; audience_roles: string[] } {
  const a = typeof audience === "string" && (AUDIENCES as readonly string[]).includes(audience) ? audience : null;
  if (!a) throw new Error("Pick who can see the report: everyone, some roles, or just you.");
  const list = Array.isArray(roles) ? [...new Set(roles.map(String).filter((r) => r && r !== "rep"))].slice(0, 10) : [];
  if (a === "roles" && !list.length) throw new Error("Pick at least one role that can see the report.");
  return { audience: a, audience_roles: a === "roles" ? list : [] };
}

const PERIOD_MIGRATION = "Saving a default period needs a database update (migration 20261102000000).";

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

export async function createReport(ownerId: string, input: ReportInput): Promise<Report> {
  const row: Record<string, unknown> = {
    owner_id: ownerId,
    title: text(input.title, 120) || "Untitled report",
    description: text(input.description, 500) || null,
    widgets: normalizeWidgets(input.widgets ?? []),
  };
  if (input.period !== undefined) row.period = input.period === null ? null : normalizePeriod(input.period);
  if (input.schedule !== undefined) Object.assign(row, await scheduleColumns(input.schedule, input.schedule_enabled !== false));
  const cols = row.period === undefined ? BASE_COLS : COLS;
  let data: unknown = null;
  let error: { message?: string; code?: string } | null = null;
  if (input.draft === true) {
    // A preview never emails: its schedule waits, switched off, until Save.
    const draft: Record<string, unknown> = { ...row, is_draft: true };
    if (draft.schedule) Object.assign(draft, { schedule_enabled: false, next_run_at: null });
    ({ data, error } = await supabaseServer.from("custom_reports").insert(draft).select(`${cols}, is_draft`).single());
  }
  // Not a preview — or previews aren't available yet (no column): save it outright.
  if (input.draft !== true || noDraftColumn(error)) {
    ({ data, error } = await supabaseServer.from("custom_reports").insert(row).select(cols).single());
  }
  if (error) throw new Error(noPeriodColumn(error) ? PERIOD_MIGRATION : reportsReady(error) ? error.message : "Reports aren't set up yet (database migration pending).");
  // Read it back with every column that exists (audience etc.), so it can be published straight away.
  const created = data as unknown as Report;
  return (await getReport(created.id)) ?? created;
}

export async function updateReport(existing: Report, input: ReportInput): Promise<Report> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const content: Record<string, unknown> = {};
  if (input.title !== undefined) content.title = text(input.title, 120) || existing.pending?.title || existing.title;
  if (input.description !== undefined) content.description = text(input.description, 500) || null;
  if (input.widgets !== undefined) content.widgets = normalizeWidgets(input.widgets);
  if (input.period !== undefined) content.period = input.period === null ? null : normalizePeriod(input.period);

  // A published report keeps its edits aside until they're published (when the publish columns exist).
  const publishable = existing.audience !== undefined;
  const published = !existing.is_draft;
  if (publishable && published) {
    if (input.discard_pending === true) patch.pending = null;
    const merged = Object.keys(content).length ? { ...(existing.pending ?? {}), ...content } : input.discard_pending === true ? null : existing.pending;
    if (input.publish === true && merged) {
      // Publish changes: they become the report everyone sees, and the email uses.
      Object.assign(patch, merged, { pending: null, published_at: new Date().toISOString() });
    } else if (Object.keys(content).length) {
      patch.pending = merged;
    }
  } else {
    Object.assign(patch, content);
  }
  if (input.audience !== undefined) {
    if (!publishable) throw new Error(PUBLISH_MIGRATION);
    Object.assign(patch, readAudience(input.audience, input.audience_roles));
  }

  // Save / publish a preview: it joins the list, and a schedule it was built with starts.
  const saving = (input.is_draft === false || input.publish === true) && existing.is_draft === true;
  if (saving) {
    patch.is_draft = false;
    if (publishable) patch.published_at = new Date().toISOString();
    if (existing.schedule && input.schedule === undefined && input.schedule_enabled === undefined) {
      patch.schedule_enabled = true;
      patch.next_run_at = nextRunAt(existing.schedule).toISOString();
    }
  }
  if (input.schedule !== undefined) {
    // While it's still a preview the schedule is kept but stays off.
    const on = existing.is_draft && !saving ? false : input.schedule_enabled !== undefined ? input.schedule_enabled === true : true;
    Object.assign(patch, await scheduleColumns(input.schedule, on));
  } else if (input.schedule_enabled !== undefined && existing.schedule) {
    // Pause / resume without touching the schedule itself.
    const on = input.schedule_enabled === true;
    patch.schedule_enabled = on;
    patch.next_run_at = on ? nextRunAt(existing.schedule).toISOString() : null;
  }
  const cols = publishable ? PUBLISH_COLS : patch.period === undefined ? BASE_COLS : COLS;
  const { data, error } = await supabaseServer.from("custom_reports").update(patch).eq("id", existing.id).select(cols).single();
  if (error) throw new Error(noPeriodColumn(error) ? PERIOD_MIGRATION : missingColumn(error) ? PUBLISH_MIGRATION : error.message);
  return { ...existing, ...(data as unknown as Report), ...(saving ? { is_draft: false } : {}), owner_name: existing.owner_name };
}

export async function deleteReport(id: string): Promise<void> {
  const { error } = await supabaseServer.from("custom_reports").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
