import { supabaseServer } from "@/lib/supabaseServer";
import { accessReviewStatus, accessRoster } from "@/lib/accessReview";
import { canUseAmazonPayments } from "@/lib/amazonPaymentAccess";
import { amazonSetup } from "@/lib/amazonSetup";
import { passwordDaysLeft } from "@/lib/passwordPolicy";
import {
  actionRecord,
  blankControls,
  planForEditor,
  day,
  fields,
  monthsAfter,
  notificationDue,
  staffPlan,
  type Entry,
  type SecurityData,
} from "@/lib/amazonSecurity";

const TABLE = "amazon_security_records";
type Actor = { id: string; access: string | null };

async function records(): Promise<Entry[]> {
  const rows: Entry[] = [];
  for (let i = 0; ; i += 200) {
    const { data, error } = await supabaseServer
      .from(TABLE)
      .select("id,created_at,kind,actor_id,previous_id,payload")
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .range(i, i + 199);
    if (error || !data) throw new Error("Security records unavailable.");
    rows.push(...(data as Entry[]));
    if (data.length < 200) return rows;
  }
}

export async function securityOverview(me: Actor): Promise<SecurityData> {
  const rows = await records();
  const active = staffPlan(rows.find((r) => r.kind === "approved"));
  const acks = new Set(
    rows.filter((r) => r.kind === "ack" && r.previous_id === active?.id).map((r) => r.actor_id),
  );
  const result: SecurityData = { owner: me.access === "owner", active, acknowledged: acks.has(me.id) };
  if (!result.owner) return result;
  const [roster, review] = await Promise.all([accessRoster(), accessReviewStatus()]);
  const staff = roster.filter((p) => p.access !== "rep");
  const latest = rows.find((r) => ["approved", "draft"].includes(r.kind));
  const controls = rows.find((r) => r.kind === "controls");
  const transport = process.env.FISHBOWL_API_URL?.split(":")[0]?.toLowerCase();
  const listing = amazonSetup();
  result.private = {
    plan: planForEditor(
      latest,
      staff.find((p) => p.id === me.id),
    ),
    planId: latest?.id ?? null,
    controls: controls ? fields(controls.payload, blankControls) : blankControls,
    controlsId: controls?.id ?? null,
    reviewDue: review.dueAt,
    transport: transport === "http" || transport === "https" ? transport : "unknown",
    credentialsConfigured: listing.configured,
    listingSetup: listing.detail,
    staff: staff.map((p) => ({
      name: p.name,
      access: p.access,
      payments: canUseAmazonPayments(p.id, p.access),
      mfa: p.twoStep,
      password: (passwordDaysLeft(p.passwordChangedAt) ?? 0) > 0,
      inactive: !p.lastSignInAt || Date.parse(p.lastSignInAt) < Date.now() - 90 * day,
      acknowledged: acks.has(p.id),
    })),
    history: rows
      .filter((r) => r.kind !== "draft")
      .map((r) => {
        const summary = {
          draft: "Private draft",
          approved: ["Plan approved", (r.payload.contacts as { review?: string })?.review]
            .filter(Boolean)
            .join(" · "),
          ack: "Staff acknowledgment",
          controls: "Evidence updated",
          incident: "Incident logged · " + String(r.payload.reference),
          notified: "Amazon notice recorded · " + String(r.payload.reference),
        }[r.kind];
        return {
          id: r.id,
          date: r.created_at,
          actor: staff.find((p) => p.id === r.actor_id)?.name ?? "Former team member",
          summary,
        };
      }),
    incidents: rows
      .filter((r) => r.kind === "incident")
      .map((r) => ({
        id: r.id,
        reference: String(r.payload.reference),
        detected: String(r.payload.time),
        due: notificationDue(String(r.payload.time)),
        notified:
          (rows.find((n) => n.kind === "notified" && n.previous_id === r.id)?.payload.time as string) ?? null,
      })),
  };
  return result;
}

export class InvalidRecord extends Error {}
export async function addSecurityRecord(me: Actor, body: Record<string, unknown>) {
  const rows = await records();
  let record;
  try {
    record = actionRecord(body, rows, me.id, me.access === "owner");
  } catch (e) {
    throw new InvalidRecord(e instanceof Error ? e.message : "Check the form.");
  }
  const { error } = await supabaseServer.from(TABLE).insert(record);
  if (error?.code === "23505")
    throw new InvalidRecord("Another update was recorded. Refresh to see the latest version.");
  if (error) throw new Error("Couldn't save the record.");
}

export async function securityReminders(userId: string) {
  const { data } = await supabaseServer.from("profiles").select("access").eq("id", userId).maybeSingle();
  const owner = data?.access === "owner";
  const notes: string[] = [];
  const rows = await records();
  const active = staffPlan(rows.find((r) => r.kind === "approved"));
  const soon = (date: string) => Date.parse(date) <= Date.now() + 14 * day;
  if (active && !rows.some((r) => r.kind === "ack" && r.actor_id === userId && r.previous_id === active.id))
    notes.push("Read and acknowledge the security plan");
  if (owner) {
    if (!active) notes.push("Complete and approve the security plan");
    else if (soon(active.due)) notes.push("Review the security plan by " + active.due.slice(0, 10));
    const rotation = rows.find((r) => r.kind === "controls")?.payload.rotation;
    if (typeof rotation === "string" && rotation && soon(monthsAfter(rotation, 12)))
      notes.push("Review annual credential rotation");
    for (const r of rows.filter((r) => r.kind === "incident")) {
      if (!rows.some((n) => n.kind === "notified" && n.previous_id === r.id))
        notes.unshift(
          "Amazon incident notice due " +
            notificationDue(String(r.payload.time)).slice(0, 16).replace("T", " ") +
            " UTC",
        );
    }
  }
  return notes.map((title, i) => ({
    id: "security-" + i,
    type: "task" as const,
    title,
    subtitle: "Open the security plan and review next steps",
    href: "/settings?section=security",
    ts: null,
    unread: false,
  }));
}
