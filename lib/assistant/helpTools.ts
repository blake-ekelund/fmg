import type Anthropic from "@anthropic-ai/sdk";
import { studioTool } from "@/lib/studio/tool";
import { projectRead, projectWrite } from "@/lib/projects/tools";
import type { UserRole } from "@/components/UserContext";
import { canUseAmazonPayments } from "@/lib/amazonPaymentAccess";
import { canOpenPath } from "@/components/navConfig";
import { supabaseServer } from "@/lib/supabaseServer";
import { insertTaskAs } from "@/lib/taskInsert";
import { SITES, SITE_NAMES, loadSiteStock, siteCounts, siteStockTable, type Site, type SiteCell } from "@/lib/siteInventory";
import { TOOL_DEFS as DATA_TOOL_DEFS, runTool as runDataTool } from "./tools";
import { FILTER_OPS, METRIC_FNS, datasetsForRole, describeDatasets, runQuery, type QuerySpec } from "./dataCatalog";
import { searchConversations } from "./sageMemory";
import { guideForRole, type GuideEntry } from "@/lib/help";
import { listKeyDates } from "@/lib/keyDatesStore";
import { addDays, fmgToday } from "@/lib/keyDates";
import { searchLibraryImages } from "@/lib/email/libraryImages";
import { findProductPhotos } from "@/lib/email/productPhotos";
import { AUTOMATION_REPEATS, AUTOMATION_STARTS, overlapsWith, planAutomation, sendDays } from "@/lib/automations/sageBuild";
import {
  PLAN_AUDIENCES,
  PLAN_ITEM_STATUSES,
  PLAN_KINDS,
  gatherPlanContext,
  getPlan,
  monthKey,
  monthLabel,
  patchItems,
  savePlan,
  type PlanKind,
} from "@/lib/marketingPlan";
import { exportFilename, probeExport, readExportSpec, type ExportSpec } from "./reportExport";
import { JE_COLUMNS, JE_COLUMN_LABELS, type SavedSettlement } from "@/lib/amazonSettlement";
import { normalizeWidgets, runReport } from "@/lib/reports/run";
import { describeSchedule } from "@/lib/reports/schedule";
import { canEditCatalog } from "@/lib/catalogAccess";
import { getAccessTokenForUser } from "@/lib/email/tokens";
import { canEdit, canView, createReport, getReport, listReports, resolveRecipients, updateReport, withPending, type ReportInput } from "@/lib/reports/store";
import { houseRulesPrompt, lintWidgets } from "@/lib/reports/rules";
import { describeRule, fillName, nextOccurrence, type RecurringRule } from "@/lib/recurringTasks";
import { parseArAging } from "@/lib/arAging";
import { parseDelimited } from "@/lib/imports/engine";
import { COMPARE_MODES, PERIOD_PRESETS } from "@/lib/reports/reportPeriod";
import type { UsageTally } from "./sageUsage";
import { IMPORT_KINDS, adapterFor, type ImportAdapter } from "@/lib/imports/adapters";
import { COL_APPLY, COL_ID, autoMap, describeCounts, parseTable, planImport, type Decision, type ParsedTable } from "@/lib/imports/engine";
import { productRows } from "@/lib/imports/productSheet";
import { NEW_PRODUCT_FIELDS } from "@/lib/imports/newProductRules";
import { READ_FROM } from "@/lib/imports/readFrom";
import { cardFor, recentBatches, saveProposal, type ImportCard } from "@/lib/imports/store";
import { CHART_KINDS, FORMATS, FREQUENCIES, WIDGET_TYPES, type Widget } from "@/lib/reports/types";

/**
 * What Sage (the in-app assistant) can DO, beyond explaining the site.
 *
 * The rule: Sage creates DRAFTS and looks things up. It never sends, publishes,
 * schedules, deletes or pushes anything — every create here lands as a draft
 * the user opens, checks and ships themselves. That keeps every action
 * reversible without needing a confirm step in the chat. (Importing an Amazon
 * settlement saves a journal entry, but it's derived from the user's own file,
 * internal-only, and deletable on the page.)
 *
 * Each tool is gated on a page: it's only offered when the user's role can open
 * that page (canOpenPath), so Sage can't do anything the user couldn't do
 * by hand. Creates that have an API route call it server-to-server with the
 * user's own token, so they run through exactly the same validation and
 * permission checks as the UI; the rest mirror what the page writes.
 */

export type ToolContext = {
  direct?: boolean;
  /** Staff profile from the verified session, never from the conversation. */
  firstName?: string;
  role: UserRole;
  userId: string;
  /** Origin of the incoming request, for server-to-server calls to our own routes. */
  origin: string;
  /** The user's "Bearer …" header, forwarded so self-calls act as them. */
  authorization: string;
  /** The saved conversation this turn belongs to (excluded from recall). */
  conversationId?: string | null;
  /** Text files the user attached in this chat (resent each turn by the widget). */
  attachments?: { name: string; text: string }[];
  /** The page the user is on, for tools that act on "this product" / "this page". */
  pathname?: string;
  /** Usage tally the agent loop fills in (lib/assistant/sageUsage.ts). */
  usage?: UsageTally;
};

/** Something Sage made — shown in the chat as a button to open it. */
export type ToolAction =
  | { label: string; review: import("./direct").DirectReview }
  | { label: string; href: string }
  /** A report: the widget posts `spec` to /api/help/export and saves the file. */
  | { label: string; download: { spec: ExportSpec; filename: string } }
  /** A ready-made file from one of our own routes. */
  | { label: string; file: { url: string; filename: string } }
  /** Schedule / publish — runs only when the user clicks "Yes, …" on the card. */
  | { label: string; confirm: PublishConfirm }
  /** A mass import waiting for the user: review file, Apply, Undo. */
  | { label: string; import: ImportCard };

export type PublishConfirm = {
  kind: "social" | "blog";
  id: string;
  mode: "schedule" | "publish_now";
  /** ISO time for a schedule. */
  when: string | null;
  title: string;
  /** e.g. "NI · Instagram + Facebook". */
  detail: string;
  /** Set by the widget once the user acts. */
  state?: "done" | "cancelled";
  result?: string;
};

type ToolResult = { result: unknown; action?: ToolAction };

export type HelpTool = {
  def: Anthropic.Tool;
  /** Page the user must be able to open for this tool to be offered ("*" = any staff). */
  page: string;
  /** Shown in the chat while it runs, e.g. "Writing the email…". */
  status: string;
  /** Changes the catalog (discounts, ordering rules): hidden from view-only roles, see lib/catalogAccess.ts. */
  changesCatalog?: true;
  run: (input: Record<string, unknown>, ctx: ToolContext) => Promise<ToolResult>;
};

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

async function callApi<T>(ctx: ToolContext, method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
  const res = await fetch(new URL(path, ctx.origin), {
    method,
    headers: { "Content-Type": "application/json", Authorization: ctx.authorization },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !json) throw new Error(json?.error ?? `${path} failed (${res.status}).`);
  return json;
}

const str = (v: unknown, max = 4000) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(v as T) ? (v as T) : fallback;
const pickMany = <T extends string>(v: unknown, allowed: readonly T[]): T[] =>
  Array.isArray(v) ? v.filter((x): x is T => allowed.includes(x as T)) : [];

/* ------------------------------------------------------------------ */
/* Create tools                                                       */
/* ------------------------------------------------------------------ */

const TEMPLATE_PURPOSES = ["newsletter", "winback", "promotion", "product_launch", "welcome", "announcement", "other"] as const;

/* ---- Email folders, sequences and chosen images ---- */

type GeneratedEmail = { subject: string; preview_text: string; blocks: unknown[]; images_missing?: string[]; product_photos_missing?: string[] };

const PRODUCTS_PARAM = {
  type: "array",
  items: { type: "string" },
  description:
    "The products this email features, by name, at most 8. ALWAYS pass this when the email features specific products: each one's own photo, fragrance, size and price (retail for shoppers, wholesale for wholesale buyers, none when the email goes to both) are looked up in the catalog and placed on its product card, so the email doesn't come out with empty photo slots. Give the full name with the product type (\"Ho Ho Glow Mini Hand Creme\", \"Hand + Body Lotion\", \"Lavender Ylang Body Butter\") or a part number (\"110-00-02\"). A product line with no fragrance named gets one fragrance picked for its photo.",
} as const;

/**
 * Look up the featured products' photos for the email writer. `send` goes to
 * /api/email/generate as product_images; `report` goes back to Sage so it can
 * say which fragrance each line is shown in and which products had no photo.
 */
async function productShotsFor(names: unknown, brand: "ni" | "sassy" | "both", audience: "wholesale" | "d2c" | "both") {
  const asked = Array.isArray(names) ? names.filter((n): n is string => typeof n === "string" && !!n.trim()).map((n) => n.trim().slice(0, 120)) : [];
  if (!asked.length) return { send: [], report: {} as Record<string, unknown>, notes: [] as string[] };
  const { found, missing } = await findProductPhotos(asked, brand, audience);
  const notes: string[] = [];
  if (missing.length) {
    notes.push(
      `No catalog photo was found for: ${missing.join(", ")}. Tell the user those cards have no photo, and that a front photo on the product's page (Products) fixes it for next time.`,
    );
  }
  return {
    send: found.map((f) => ({ product: f.name, fragrance: f.fragrance, size: f.size, price: f.price, retailPrice: f.retailPrice, priceFor: audience, url: f.url })),
    report: {
      ...(found.length
        ? {
            product_photos: found.map((f) => ({ product: f.asked, shown_as: [f.name, f.fragrance, f.size].filter(Boolean).join(", "), price: f.price })),
            prices_shown:
              audience === "wholesale"
                ? "wholesale prices (a product with no wholesale price in the catalog shows none)"
                : audience === "d2c"
                  ? "retail prices"
                  : "none: the email goes to shoppers and wholesale buyers, who pay different prices",
          }
        : {}),
      ...(missing.length ? { products_without_a_photo: missing } : {}),
    },
    notes,
  };
}

/** What the writer reports back about photos, as notes for Sage to pass on. */
function photoNotes(gen: GeneratedEmail): string[] {
  return [
    gen.images_missing?.length ? `These requested images were not placed: ${gen.images_missing.join(", ")}. Say which, so the user can add them in the editor.` : "",
    gen.product_photos_missing?.length
      ? `These products' photos could not be placed (the email doesn't show them as product cards): ${gen.product_photos_missing.join(", ")}. Say which.`
      : "",
  ].filter(Boolean);
}

const urlList = (v: unknown, max = 8): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^https:\/\//.test(x.trim())).map((x) => x.trim()).slice(0, max) : [];

/**
 * The folder name to file under: an existing folder when one matches ignoring
 * case (so "welcome series" doesn't start a second folder next to "Welcome
 * series"), otherwise the name as given. `ready` is false when folders aren't
 * available yet (the migration hasn't run) — the caller then saves unfiled.
 */
async function resolveFolder(name: string): Promise<{ folder: string; ready: boolean }> {
  const wanted = name.trim().replace(/\s+/g, " ").slice(0, 60);
  const { data, error } = await supabaseServer.from("email_templates").select("folder").not("folder", "is", null).limit(1000);
  if (error) return { folder: wanted, ready: false };
  const match = ((data ?? []) as { folder: string | null }[])
    .map((r) => r.folder ?? "")
    .find((f) => f.toLowerCase() === wanted.toLowerCase());
  return { folder: match || wanted, ready: true };
}

/** Insert one generated draft. Falls back to an unfiled save before the folders migration. */
async function saveGeneratedTemplate(row: Record<string, unknown>, filing: { folder: string; folder_order: number | null } | null) {
  const insert = (r: Record<string, unknown>) => supabaseServer.from("email_templates").insert(r).select("id").single();
  let filed = !!filing;
  let { data, error } = await insert(filing ? { ...row, ...filing } : row);
  if (error && filing) {
    filed = false;
    ({ data, error } = await insert(row));
  }
  if (error || !data) throw new Error(error?.message ?? "Couldn't save the template.");
  return { id: data.id as string, filed };
}

/** Same row the editor's first autosave writes for a wizard-made template. */
const draftRow = (name: string, brand: string, channel: string, purpose: string[], gen: GeneratedEmail, description: string) => ({
  name,
  subject: gen.subject,
  type: "email",
  brand,
  channel,
  source: "blocks",
  blocks: gen.blocks,
  raw_html: null,
  text_body: null,
  sms_body: "",
  preview_text: gen.preview_text,
  from_name: "",
  purpose,
  description,
  status: "draft",
  updated_at: new Date().toISOString(),
});

const findImages: HelpTool = {
  page: "/templates",
  status: "Looking through the Image Library…",
  def: {
    name: "find_images",
    description:
      "Search the Image Library (Marketing → Image Library) for photos by what they show: title, description, alt text or folder. Use it when the user wants particular images in an email (\"use the lavender hand cream photo\", \"the holiday gift set shots\"). Returns each image's url — pass the ones they want as image_urls to create_email_template / create_email_sequence. With no query it lists the most recently added.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Words describing the image, e.g. 'lavender hand cream' or 'holiday gift set'." },
      },
    },
  },
  async run(input) {
    const images = await searchLibraryImages(str(input.query, 120), 12);
    return {
      result: images.length
        ? { images, note: "Tell the user which ones you found by title (not the url) and confirm which to use before building, unless it's a single clear match." }
        : { images: [], note: "Nothing in the Image Library matches. Photos need a title or description there to be found; the user can add or describe them on Marketing → Image Library, then ask again." },
    };
  },
};

const MAX_SEQUENCE_EMAILS = 7;

type SequenceEmail = { name: string; timing: string; brief: string; images: string[]; products: unknown };

/**
 * Write the emails of a sequence as drafts in one folder. Shared by
 * create_email_sequence and create_email_automation. All emails are written
 * at once: each is its own request, so the whole sequence takes about as long
 * as one email. Throws when none could be written.
 */
async function writeSequence(
  ctx: ToolContext,
  o: { folder: string; brand: "ni" | "sassy" | "both"; channel: "wholesale" | "d2c" | "both"; purpose: string[]; shared: string; emails: SequenceEmail[] },
) {
  const { brand, channel, purpose, shared, emails } = o;
  const { folder, ready } = await resolveFolder(o.folder);
  const total = emails.length;
  const outline = emails.map((e, i) => `${i + 1}. ${e.name || "Email"} (${e.timing || "no timing set"})`).join("\n");

  const settled = await Promise.allSettled(
    emails.map(async (e, i) => {
      const name = `${folder} ${i + 1}: ${e.name || `Email ${i + 1}`}`.slice(0, 120);
      const prompt = [
        `This is email ${i + 1} of ${total} in the "${folder}" sequence. It goes out: ${e.timing || "not set"}.`,
        `The whole sequence, in order:\n${outline}`,
        `Write ONLY email ${i + 1}. Don't repeat what the other emails cover; it should read as the next step after the one before it, in the same voice and look.`,
        shared ? `For the whole sequence: ${shared}` : "",
        `This email: ${e.brief}`,
      ]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 4000);
      const shots = await productShotsFor(e.products, brand, channel);
      const gen = await callApi<GeneratedEmail>(ctx, "POST", "/api/email/generate", { brand, channel, purpose, prompt, name, use_images: e.images, product_images: shots.send });
      const description = `Email ${i + 1} of ${total}${e.timing ? ` · ${e.timing}` : ""} · Drafted by Sage`;
      const saved = await saveGeneratedTemplate(draftRow(name, brand, channel, purpose, gen, description), ready ? { folder, folder_order: i + 1 } : null);
      return { position: i + 1, id: saved.id, filed: saved.filed, name, subject: gen.subject, timing: e.timing, images_missing: [...(gen.images_missing ?? []), ...(gen.product_photos_missing ?? [])], photos: shots.report };
    }),
  );

  const created = settled.flatMap((s) => (s.status === "fulfilled" ? [s.value] : []));
  const failed = settled.flatMap((s, i) =>
    s.status === "rejected" ? [{ position: i + 1, name: emails[i].name, error: s.reason instanceof Error ? s.reason.message : "failed" }] : [],
  );
  if (!created.length) throw new Error(`None of the emails could be written. ${failed[0]?.error ?? ""}`.trim());
  return { folder, total, created, failed, filed: created.every((c) => c.filed) };
}

const sequenceEmails = (raw: unknown, timing: (e: Record<string, unknown>, i: number) => string): SequenceEmail[] =>
  (Array.isArray(raw) ? raw : [])
    .map((e) => (e && typeof e === "object" ? (e as Record<string, unknown>) : {}))
    .map((e, i) => ({ name: str(e.name, 80), timing: timing(e, i), brief: str(e.brief, 2500), images: urlList(e.image_urls), products: e.products }))
    .filter((e) => e.brief)
    .slice(0, MAX_SEQUENCE_EMAILS);

const createEmailSequence: HelpTool = {
  page: "/templates",
  status: "Writing the emails…",
  def: {
    name: "create_email_sequence",
    description:
      `Create a SEQUENCE of designed emails that belong together (welcome series, abandoned cart, win-back, launch, post-purchase, a multi-email campaign): 2–${MAX_SEQUENCE_EMAILS} DRAFTS written by AI, filed in one folder on the Email Templates page, in order. Nothing is sent and no automation is created. Plan the arc yourself first — each email needs its own job, angle and timing, building on the one before — and only call this after the user has approved your outline. Takes about a minute.`,
    input_schema: {
      type: "object",
      properties: {
        folder: { type: "string", description: "Name of the sequence, used as the folder, e.g. 'Sassy Welcome Series' or 'NI Abandoned Cart'. Include the brand." },
        brand: { type: "string", enum: ["ni", "sassy", "both"], description: "Natural Inspirations, Sassy, or both." },
        audience: { type: "string", enum: ["wholesale", "d2c", "both"], description: "Wholesale retailers, direct-to-consumer shoppers, or both." },
        purposes: { type: "array", items: { type: "string", enum: [...TEMPLATE_PURPOSES] } },
        shared_brief: {
          type: "string",
          description: "What every email in the sequence shares: the goal, the offer or code and where it appears, products, tone, anything the user asked for.",
        },
        emails: {
          type: "array",
          minItems: 2,
          maxItems: MAX_SEQUENCE_EMAILS,
          description: "The emails, in send order.",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Short title for this email, e.g. 'Welcome + brand story'. The tool adds the sequence name and number." },
              timing: { type: "string", description: "When it goes out, e.g. 'Right away', '2 days after email 1', '1 hour after the cart is left'." },
              brief: { type: "string", description: "This email's own job: the angle, the main message, what to feature, the call to action. Specific and different from the others." },
              image_urls: { type: "array", items: { type: "string" }, description: "Optional: Image Library urls (from find_images) this email must use." },
              products: PRODUCTS_PARAM,
            },
            required: ["name", "timing", "brief"],
          },
        },
      },
      required: ["folder", "brand", "audience", "emails"],
    },
  },
  async run(input, ctx) {
    const brand = pick(input.brand, ["ni", "sassy", "both"] as const, "both");
    const channel = pick(input.audience, ["wholesale", "d2c", "both"] as const, "both");
    const purpose = pickMany(input.purposes, TEMPLATE_PURPOSES);
    const shared = str(input.shared_brief);
    const emails = sequenceEmails(input.emails, (e) => str(e.timing, 120));
    if (emails.length < 2) throw new Error("A sequence needs at least two emails, each with its own brief. For a single email use create_email_template.");

    const { folder, total, created, failed, filed } = await writeSequence(ctx, { folder: str(input.folder, 60) || "Email sequence", brand, channel, purpose, shared, emails });
    const notes = [
      failed.length
        ? `${failed.length} of ${total} emails could not be written — say which, and offer to try those again with create_email_template (folder "${folder}").`
        : "",
      filed
        ? ""
        : "The emails were created but could not be put in a folder, because folders are not switched on in the database yet. They are on the Templates page, named with the sequence name and number.",
      created.some((c) => c.images_missing.length) ? "Some requested images were not placed (see images_missing) — say which emails, so the user can add them in the editor." : "",
    ].filter(Boolean);
    return {
      result: {
        created: created.length,
        of: total,
        folder: filed ? folder : null,
        emails: created.map(({ position, name, subject, timing, images_missing, photos }) => ({
          position,
          name,
          subject,
          timing,
          ...photos,
          ...(images_missing.length ? { images_missing } : {}),
        })),
        ...(failed.length ? { failed } : {}),
        ...(notes.length ? { tell_the_user: notes.join(" ") } : {}),
        note: "All drafts. Nothing sends until someone adds them to an automation or sends them from the Templates page.",
      },
      action: filed
        ? { label: `Open the “${folder}” folder`, href: `/templates?folder=${encodeURIComponent(folder)}` }
        : { label: "Open Email Templates", href: "/templates" },
    };
  },
};

/**
 * A whole automation in one go: the emails (drafts in one folder), the
 * automation itself (who / starts / stops) and its steps with their waits.
 * It is always created switched OFF: turning an automation on emails
 * customers, and that stays a person's click on the Automations page.
 */
const createEmailAutomation: HelpTool = {
  page: "/automations",
  status: "Building the automation…",
  def: {
    name: "create_email_automation",
    description:
      `Build a complete email AUTOMATION: writes its 1–${MAX_SEQUENCE_EMAILS} emails as drafts in one folder, creates the automation on the Automations page (who it's for, what starts it, what stops it) and adds each email as a step with its wait. It is created switched OFF and sends nothing: a person reviews it, sends a test and turns it on there. Use when the user wants emails that go out on their own (welcome series, reorder reminder, win-back, post-purchase, a dated campaign that should run itself). For emails with no automation, use create_email_sequence. Plan it first and only call this after the user has approved the plan. Takes about a minute.`,
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Name of the automation, with the brand, e.g. 'Sassy Welcome Series' or 'NI Wholesale Win-back'. Also the emails' folder." },
        goal: { type: "string", description: "One line on what it is for, shown under the name." },
        brand: { type: "string", enum: ["ni", "sassy", "both"], description: "Natural Inspirations, Sassy, or both. For shoppers, one brand limits it to people who bought that brand." },
        audience: { type: "string", enum: ["d2c", "wholesale"], description: "Retail shoppers (d2c) or wholesale buyers. One per automation." },
        starts: {
          type: "string",
          enum: [...AUTOMATION_STARTS],
          description:
            "What puts someone in: first_order / last_order = some days after their first / most recent order (set days_after); at_risk / churned = when they haven't ordered for long enough to be counted at risk / lost; date = everyone in the audience on start_date; manual = only when added by hand.",
        },
        days_after: { type: "number", description: "For first_order / last_order: days after the order that they enter. 0 = the same day." },
        start_date: { type: "string", description: "For starts=date: YYYY-MM-DD." },
        repeats: { type: "string", enum: [...AUTOMATION_REPEATS], description: "For starts=date: whether it repeats. Default none." },
        include_backlog: {
          type: "boolean",
          description: "Also take in people who ALREADY qualify when it is turned on (for at_risk / churned that is everyone at risk or lost today). Default false: only people who newly qualify. Only true when the user asked for it.",
        },
        stop_on_order: { type: "boolean", description: "Take someone out when they place an order. Default true (false for a dated send)." },
        stop_on_click: { type: "boolean", description: "Take someone out when they click a link in one of the emails. Default false." },
        stop_after_days: { type: "number", description: "Take someone out after this many days with no response. Optional." },
        restart_on_reorder: { type: "boolean", description: "For first_order / last_order: someone who orders again starts over at the first email. Default false." },
        priority: { type: "number", description: "1 (highest) to 10. A person is in one journey at a time; the higher priority goes first. Default 5." },
        purposes: { type: "array", items: { type: "string", enum: [...TEMPLATE_PURPOSES] } },
        shared_brief: { type: "string", description: "What every email shares: the goal, the offer or code and which emails carry it, the tone, anything the user asked for." },
        emails: {
          type: "array",
          minItems: 1,
          maxItems: MAX_SEQUENCE_EMAILS,
          description: "The emails, in send order.",
          items: {
            type: "object",
            properties: {
              name: { type: "string", description: "Short title, e.g. 'Welcome + brand story'. The tool adds the automation name and number." },
              wait_days: { type: "number", description: "Days to wait after the email before it (for the first email: after the person enters; usually 0)." },
              brief: { type: "string", description: "This email's own job: the angle, the main message, what to feature, the call to action. Specific and different from the others." },
              image_urls: { type: "array", items: { type: "string" }, description: "Optional: Image Library urls (from find_images) this email must use." },
              products: PRODUCTS_PARAM,
            },
            required: ["name", "wait_days", "brief"],
          },
        },
      },
      required: ["name", "brand", "audience", "starts", "emails"],
    },
  },
  async run(input, ctx) {
    const brand = pick(input.brand, ["ni", "sassy", "both"] as const, "both");
    const audience = pick(input.audience, ["d2c", "wholesale"] as const, "d2c");
    const starts = pick(input.starts, AUTOMATION_STARTS, "manual");
    const purpose = pickMany(input.purposes, TEMPLATE_PURPOSES);
    const name = str(input.name, 60) || "New automation";
    const rawEmails = (Array.isArray(input.emails) ? input.emails : []).map((e) => (e && typeof e === "object" ? (e as Record<string, unknown>) : {}));
    const waitOf = (e: Record<string, unknown>) => Math.max(0, Math.round(Number(e.wait_days) || 0));

    // Days from entering to each email, for the writer ("goes out: day 4").
    const withBrief = rawEmails.filter((e) => str(e.brief, 2500)).slice(0, MAX_SEQUENCE_EMAILS);
    if (!withBrief.length) throw new Error("An automation needs at least one email with a brief.");
    const dayOf = sendDays(withBrief.map(waitOf));
    const emails = sequenceEmails(withBrief, (_e, i) => (dayOf[i] === 0 ? "Right when they enter" : `Day ${dayOf[i]} after they enter`));

    // Check the answers make an automation BEFORE writing any email.
    const bool = (v: unknown) => (typeof v === "boolean" ? v : undefined);
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
    const answers = {
      brand,
      audience,
      starts,
      daysAfter: num(input.days_after),
      startDate: str(input.start_date, 10) || undefined,
      repeats: pick(input.repeats, AUTOMATION_REPEATS, "none"),
      includeBacklog: bool(input.include_backlog),
      stopOnOrder: bool(input.stop_on_order),
      stopOnClick: bool(input.stop_on_click),
      stopAfterDays: num(input.stop_after_days),
      restartOnReorder: bool(input.restart_on_reorder),
      priority: num(input.priority),
    };
    planAutomation({ ...answers, waits: withBrief.map(waitOf) });

    const seq = await writeSequence(ctx, { folder: name, brand, channel: audience, purpose, shared: str(input.shared_brief), emails });

    // Only the emails that were written become steps; a failed one is left
    // out, and its wait is added to the next so the later emails keep their day.
    const written = new Map(seq.created.map((c) => [c.position, c]));
    const steps: { templateId: string; wait: number; position: number }[] = [];
    let carried = 0;
    withBrief.forEach((e, i) => {
      const made = written.get(i + 1);
      if (!made) {
        carried += waitOf(e);
        return;
      }
      steps.push({ templateId: made.id, wait: waitOf(e) + carried, position: i + 1 });
      carried = 0;
    });
    const plan = planAutomation({ ...answers, waits: steps.map((s) => s.wait) });

    const { data: auto, error: autoErr } = await supabaseServer
      .from("automations")
      .insert({
        name: seq.folder,
        description: str(input.goal, 300) || null,
        trigger_type: plan.trigger_type,
        trigger_config: plan.trigger_config,
        enabled: false,
      })
      .select("id")
      .single();
    if (autoErr || !auto) {
      return {
        result: {
          error: `The emails were written (folder "${seq.folder}") but the automation could not be created: ${autoErr?.message ?? "no row returned"}. Tell the user the emails are safe in that folder, and that the automation can be made by hand on the Automations page with those emails as its steps.`,
        },
        action: { label: `Open the “${seq.folder}” folder`, href: `/templates?folder=${encodeURIComponent(seq.folder)}` },
      };
    }
    const automationId = (auto as { id: string }).id;
    const { error: stepErr } = await supabaseServer.from("automation_steps").insert(
      steps.map((s, i) => ({ automation_id: automationId, step_order: i + 1, template_id: s.templateId, delay_days: plan.delays[i], send_date: null })),
    );

    const { data: others } = await supabaseServer.from("automations").select("id, name, enabled, trigger_type, trigger_config").neq("id", automationId);
    const overlaps = overlapsWith(plan, (others ?? []) as Parameters<typeof overlapsWith>[1]);
    const days = sendDays(plan.delays);
    const missing = seq.created.filter((c) => c.images_missing.length);
    const notes = [
      stepErr ? `The automation exists but its emails could not be added as steps (${stepErr.message}). They are in the "${seq.folder}" folder; say so, and that each can be added on the automation's journey with Add email.` : "",
      seq.failed.length ? `${seq.failed.length} of ${seq.total} emails could not be written and were left out of the journey: say which, and offer to write them again.` : "",
      missing.length ? "Some requested images were not placed (see images_missing): say which emails." : "",
      ...plan.notes,
    ].filter(Boolean);

    return {
      result: {
        automation: seq.folder,
        status: "Switched OFF. It sends nothing until a person turns it on.",
        who: plan.who,
        starts: plan.startsWhen,
        stops: plan.stopsWhen,
        priority: plan.trigger_config.priority ?? null,
        emails: stepErr
          ? []
          : steps.map((s, i) => {
              const c = written.get(s.position)!;
              return { step: i + 1, day: days[i], name: c.name, subject: c.subject, ...c.photos, ...(c.images_missing.length ? { images_missing: c.images_missing } : {}) };
            }),
        ...(seq.failed.length ? { failed: seq.failed } : {}),
        ...(overlaps.length ? { other_journeys_for_these_people: overlaps } : {}),
        tell_the_user: notes.join(" "),
        next_steps_for_the_user:
          "On the Automations page: open it, read each email in the journey, use Send test, check the Who card for how many people it reaches, then turn it on. You (Sage) cannot turn it on or send a test.",
      },
      action: { label: `Open “${seq.folder}”`, href: `/automations?open=${automationId}` },
    };
  },
};

const createEmailTemplate: HelpTool = {
  page: "/templates",
  status: "Writing the email template…",
  def: {
    name: "create_email_template",
    description:
      "Create a draft directly in Email Templates when that destination was requested or Studio is unavailable. For ordinary standalone emails use Studio when available. Nothing is sent.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Template title shown in the library, e.g. 'NI Holiday Gift Guide 2026'." },
        brief: {
          type: "string",
          description:
            "What the email should say and include: goal, offer/discount, products, tone, call-to-action, hero idea. Be specific — pass along everything the user told you.",
        },
        brand: { type: "string", enum: ["ni", "sassy", "both"], description: "Natural Inspirations, Sassy, or both." },
        audience: { type: "string", enum: ["wholesale", "d2c", "both"], description: "Wholesale retailers, direct-to-consumer shoppers, or both." },
        purposes: { type: "array", items: { type: "string", enum: [...TEMPLATE_PURPOSES] } },
        folder: {
          type: "string",
          description:
            "Optional: the folder on the Email Templates page to file it in (e.g. 'Promotions', 'Sassy Welcome Series'). Only when the user asks for one or it clearly belongs with an existing set.",
        },
        image_urls: {
          type: "array",
          items: { type: "string" },
          description: "Optional: Image Library urls (from find_images) the email must use, most important first — the first becomes the hero.",
        },
        products: PRODUCTS_PARAM,
      },
      required: ["name", "brief", "brand", "audience"],
    },
  },
  async run(input, ctx) {
    const brand = pick(input.brand, ["ni", "sassy", "both"] as const, "both");
    const channel = pick(input.audience, ["wholesale", "d2c", "both"] as const, "both");
    const purpose = pickMany(input.purposes, TEMPLATE_PURPOSES);
    const name = str(input.name, 120) || "Untitled Template";
    const shots = await productShotsFor(input.products, brand, channel);
    const gen = await callApi<GeneratedEmail>(ctx, "POST", "/api/email/generate", {
      brand,
      channel,
      purpose,
      prompt: str(input.brief),
      name,
      use_images: urlList(input.image_urls),
      product_images: shots.send,
    });
    const createNotes = [...shots.notes, ...photoNotes(gen)];
    const wanted = str(input.folder, 60);
    const filing = wanted ? await resolveFolder(wanted) : null;
    const data = await saveGeneratedTemplate(
      draftRow(name, brand, channel, purpose, gen, "Drafted by Sage"),
      filing?.ready ? { folder: filing.folder, folder_order: null } : null,
    );
    return {
      result: {
        created: true,
        id: data.id,
        name,
        subject: gen.subject,
        preview_text: gen.preview_text,
        blocks: gen.blocks.length,
        folder: data.filed ? filing?.folder : null,
        ...shots.report,
        ...(createNotes.length ? { tell_the_user: createNotes.join(" ") } : {}),
        link: `/templates?edit=${data.id}`,
      },
      action: { label: `Open “${name}”`, href: `/templates?edit=${data.id}` },
    };
  },
};

type TemplateRow = {
  id: string;
  name: string | null;
  subject: string | null;
  preview_text: string | null;
  blocks: unknown;
  brand: string | null;
  channel: string | null;
  source: string | null;
  status: string | null;
  type: string | null;
  updated_at: string | null;
  [k: string]: unknown;
};

/**
 * Find the template someone means by its id or its name. An exact name wins;
 * otherwise names containing the words, newest first. More than one match comes
 * back as `choices` so Sage asks which, never guesses.
 */
async function findTemplate(ref: string): Promise<{ row: TemplateRow } | { choices: { name: string; status: string; updated: string }[] } | null> {
  const wanted = ref.trim();
  if (!wanted) return null;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(wanted)) {
    const { data } = await supabaseServer.from("email_templates").select("*").eq("id", wanted).maybeSingle();
    return data ? { row: data as TemplateRow } : null;
  }
  // % and _ are wildcards in ilike, and commas/parentheses break the filter.
  const like = `%${wanted.replace(/[%_,()\\]/g, " ").trim().replace(/\s+/g, "%")}%`;
  const { data, error } = await supabaseServer
    .from("email_templates")
    .select("*")
    .eq("type", "email")
    .ilike("name", like)
    .order("updated_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(8);
  if (error) throw new Error(`Couldn't look up the template: ${error.message}`);
  const rows = (data ?? []) as TemplateRow[];
  if (!rows.length) return null;
  const exact = rows.filter((r) => (r.name ?? "").trim().toLowerCase() === wanted.toLowerCase());
  if (exact.length === 1) return { row: exact[0] };
  if (rows.length === 1) return { row: rows[0] };
  return {
    choices: (exact.length > 1 ? exact : rows).map((r) => ({
      name: r.name ?? "Untitled",
      status: r.status ?? "draft",
      updated: (r.updated_at ?? "").slice(0, 16).replace("T", " "),
    })),
  };
}

const updateEmailTemplate: HelpTool = {
  page: "/templates",
  status: "Changing the email…",
  def: {
    name: "update_email_template",
    description:
      "Change an EXISTING designed email on the Email Templates page: the template is edited in place, keeping everything the request doesn't mention. Use for any follow-up on an email that is already built (\"put the logo at the top\", \"add the fragrance under each name\", \"make it funnier\", \"change the code to HOLIDAY20\", \"swap the hero photo\", \"new subject line\") instead of building another copy. Only drafts are changed in place; for a template that is active or archived pass save_as_copy. Nothing is sent. Takes up to a minute.",
    input_schema: {
      type: "object",
      properties: {
        template: {
          type: "string",
          description: "Which template: its id (from the create tool's result) or its name as shown on Email Templates. A name is fine; part of one works if it's unambiguous.",
        },
        changes: {
          type: "string",
          description:
            "Exactly what to change, in full: every change the user asked for, with the real words, names, codes and dates to use. Look facts up first (e.g. each product's fragrance) and write them here; the editor does not look anything up.",
        },
        image_urls: {
          type: "array",
          items: { type: "string" },
          description: "Optional: Image Library urls (from find_images) the change needs, e.g. the logo for the header or a new photo. Say in `changes` where each goes.",
        },
        products: {
          ...PRODUCTS_PARAM,
          description:
            "Products whose own catalog photo (and real fragrance, size and price) this change needs: pass them when the user says photos are missing, asks to add or swap product photos, or the change adds products. Full names with the product type, or part numbers. Say in `changes` what to do with them, e.g. \"give each product card its photo\".",
        },
        new_name: { type: "string", description: "Optional: rename the template." },
        save_as_copy: {
          type: "boolean",
          description: "Save the changed email as a NEW draft and leave the original alone. Only when the user asks to keep both versions, or the template isn't a draft.",
        },
      },
      required: ["template", "changes"],
    },
  },
  async run(input, ctx) {
    const changes = str(input.changes);
    if (!changes) throw new Error("Say what to change.");
    const found = await findTemplate(str(input.template, 200));
    if (!found) {
      throw new Error("No email template has that name. Check the name on Email Templates, or ask the user which email they mean.");
    }
    if ("choices" in found) {
      return {
        result: {
          changed: false,
          several_match: found.choices,
          tell_the_user: "More than one template matches. Ask which one (offer the names as pills, newest first) and call again with that exact name. Nothing was changed.",
        },
      };
    }
    const row = found.row;
    const name = row.name ?? "Untitled Template";
    if (row.type && row.type !== "email") throw new Error(`“${name}” is not an email template.`);
    if (row.source === "html") {
      throw new Error(`“${name}” was uploaded as an HTML file, so it can't be changed here. It has to be edited in the file and uploaded again on Email Templates.`);
    }
    if (!Array.isArray(row.blocks) || !row.blocks.length) throw new Error(`“${name}” is empty. Build it with create_email_template instead.`);
    const asCopy = input.save_as_copy === true;
    if (!asCopy && row.status && row.status !== "draft") {
      return {
        result: {
          changed: false,
          tell_the_user: `“${name}” is ${row.status}, not a draft, so it wasn't changed in place (it may already be in use). Ask "Save the change as a new draft?" and call again with save_as_copy if they say yes.`,
        },
      };
    }

    const brand = pick(row.brand, ["ni", "sassy", "both"] as const, "both");
    const channel = pick(row.channel, ["wholesale", "d2c", "both"] as const, "both");
    const shots = await productShotsFor(input.products, brand, channel);
    const gen = await callApi<GeneratedEmail & { summary?: string }>(ctx, "POST", "/api/email/generate", {
      brand,
      channel,
      prompt: changes,
      name,
      use_images: urlList(input.image_urls),
      product_images: shots.send,
      revise: { subject: row.subject ?? "", preview_text: row.preview_text ?? "", blocks: row.blocks },
    });

    const newName = str(input.new_name, 120);
    const content = {
      subject: gen.subject || row.subject || "",
      preview_text: gen.preview_text || row.preview_text || "",
      blocks: gen.blocks,
      updated_at: new Date().toISOString(),
    };
    let id = row.id;
    let savedName = newName || name;
    if (asCopy) {
      // A copy starts as a fresh draft: same settings, its own id and history.
      savedName = newName || `${name} (edited)`.slice(0, 120);
      const purpose = pickMany(row.purpose, TEMPLATE_PURPOSES);
      const folder = typeof row.folder === "string" && row.folder.trim() ? row.folder : null;
      const saved = await saveGeneratedTemplate(
        {
          ...draftRow(savedName, brand, channel, purpose, { ...gen, subject: content.subject, preview_text: content.preview_text }, "Edited by Sage"),
          from_name: typeof row.from_name === "string" ? row.from_name : "",
        },
        folder ? { folder, folder_order: null } : null,
      );
      id = saved.id;
    } else {
      // Guard on updated_at: if someone saved it in the editor while this ran,
      // don't write over their work.
      let q = supabaseServer.from("email_templates").update({ ...content, ...(newName ? { name: newName } : {}) }).eq("id", row.id);
      if (row.updated_at) q = q.eq("updated_at", row.updated_at);
      const { data, error } = await q.select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) {
        throw new Error(`“${name}” was changed in the editor while I was working, so I didn't save over it. Close the editor (it saves by itself) and ask again.`);
      }
    }

    return {
      result: {
        changed: true,
        saved_as_copy: asCopy,
        id,
        name: savedName,
        what_changed: gen.summary ?? null,
        subject: content.subject,
        preview_text: content.preview_text,
        ...shots.report,
        ...([...shots.notes, ...photoNotes(gen)].length ? { tell_the_user: [...shots.notes, ...photoNotes(gen)].join(" ") } : {}),
        note: asCopy
          ? "Saved as a new draft; the original is unchanged."
          : "The same draft was changed; there is no second copy. If the email is open in the editor, it needs a page reload to show the change.",
        link: `/templates?edit=${id}`,
      },
      action: { label: `Open “${savedName}”`, href: `/templates?edit=${id}` },
    };
  },
};

const TASK_REPEATS = ["weekly", "monthly_first_business_day", "monthly_last_business_day", "quarterly_first_business_day"] as const;
const TASK_REPEAT_RULES: Record<string, Pick<RecurringRule, "frequency" | "weekday" | "day_rule" | "month">> = {
  weekly: { frequency: "weekly", weekday: new Date().getDay(), day_rule: null, month: null },
  monthly_first_business_day: { frequency: "monthly", weekday: null, day_rule: "first_business", month: null },
  monthly_last_business_day: { frequency: "monthly", weekday: null, day_rule: "last_business", month: null },
  quarterly_first_business_day: { frequency: "quarterly", weekday: null, day_rule: "first_business", month: null },
};

const createTask: HelpTool = {
  page: "/task-list",
  status: "Adding the task…",
  def: {
    name: "create_task",
    description:
      "Add a task to the Task List. Use when the user asks you to add/create a task, to-do or reminder. If they name an owner, pass their first name; the tool checks it against the team.",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string", description: "Short task title." },
        description: { type: "string" },
        owner: { type: "string", description: "Team member's first name, e.g. 'Julie'. Omit if not given." },
        priority: { type: "string", enum: ["High", "Medium", "Low"] },
        due_date: { type: "string", description: "YYYY-MM-DD. Resolve relative dates ('Friday') using today's date." },
        repeats: {
          type: "string",
          enum: [...TASK_REPEATS],
          description:
            "Only when the user asks for a repeating task. This task is added now and one more on each later date. In the name, {month} or {last_month} is replaced with that month for each one.",
        },
      },
      required: ["name"],
    },
  },
  async run(input, ctx) {
    const name = str(input.name, 200);
    if (!name) throw new Error("A task needs a name.");
    let owner: string | null = null;
    const wanted = str(input.owner, 80);
    if (wanted) {
      // Owners are stored as staff first names (see lib/team-owners.ts).
      const { data } = await supabaseServer.from("profiles").select("first_name, access");
      const names = [...new Set(
        ((data ?? []) as { first_name: string | null; access: string | null }[])
          .filter((r) => r.access && r.access !== "rep" && r.first_name?.trim())
          .map((r) => r.first_name!.trim()),
      )];
      owner = names.find((n) => n.toLowerCase() === wanted.toLowerCase()) ?? null;
      if (!owner) return { result: { created: false, error: `No team member named "${wanted}".`, team: names } };
    }
    const due = str(input.due_date, 10);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    // Repeating: save the rule first (it starts tomorrow; this task is the first one).
    const chosen = TASK_REPEAT_RULES[pick(input.repeats, TASK_REPEATS, "" as never) as string];
    // Weekly repeats on the weekday the task is added.
    const repeat = chosen?.frequency === "weekly" ? { ...chosen, weekday: new Date(today + "T12:00:00Z").getUTCDay() } : chosen;
    let repeatNote: string | null = null;
    if (repeat) {
      const rule = { ...repeat, due_days: 0, due_day: null };
      const { error } = await supabaseServer.from("recurring_tasks").insert({
        name,
        description: str(input.description, 2000) || null,
        owner,
        priority: pick(input.priority, ["High", "Medium", "Low"] as const, "Medium"),
        ...rule,
        starts_on: addDays(today, 1),
        created_by: ctx.userId,
      });
      if (error) {
        return { result: { created: false, error: "Repeating tasks aren't set up in the database yet, so nothing was added. Offer to add it as a one-time task instead." } };
      }
      repeatNote = `${describeRule(rule)}; the next one is added on ${nextOccurrence(rule, today)}. It can be changed or stopped under Repeating on the Task List.`;
    }
    const taskName = repeat ? fillName(name, today) : name;
    // Recorded as added by the person who asked Sage, for the new-task email.
    const made = await insertTaskAs(ctx.userId, {
      name: taskName,
      description: str(input.description, 2000) || null,
      owner,
      priority: pick(input.priority, ["High", "Medium", "Low"] as const, "Medium"),
      status: "todo",
      due_date: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
      completed: false,
      notes: null,
    });
    if (made.error || !made.id) throw new Error(made.error ?? "Couldn't add the task.");
    return {
      result: { created: true, id: made.id, name: taskName, owner, link: `/task-list/${made.id}`, ...(repeatNote ? { repeats: repeatNote } : {}) },
      action: { label: "Open the task", href: `/task-list/${made.id}` },
    };
  },
};

const SOCIAL_PURPOSES = ["education", "product", "launch", "community", "seasonal", "promo"] as const;

const createSocialPost: HelpTool = {
  page: "/marketing/social",
  status: "Writing the social post…",
  def: {
    name: "create_social_post",
    description:
      "Legacy Social Media editor. Use when specifically requested or Studio is unavailable. Create a social media post DRAFT (Instagram/Facebook) — same as 'New post' with AI on the Social Media page. Nothing is posted or scheduled. Takes up to a minute.",
    input_schema: {
      type: "object",
      properties: {
        brand: { type: "string", enum: ["Sassy", "NI"] },
        brief: { type: "string", description: "What the post is about — product, message, offer, tone. Pass along everything the user said." },
        purpose: { type: "string", enum: [...SOCIAL_PURPOSES] },
        platforms: { type: "array", items: { type: "string", enum: ["instagram", "facebook"] } },
        format: { type: "string", enum: ["carousel", "single"], description: "Carousel (several slides) or a single image. Default carousel." },
        slide_count: { type: "integer", description: "Slides for a carousel, 3–8. Default 5." },
      },
      required: ["brand", "brief"],
    },
  },
  async run(input, ctx) {
    const brand = pick(input.brand, ["Sassy", "NI"] as const, "NI");
    const platforms = pickMany(input.platforms, ["instagram", "facebook"] as const);
    const plats = platforms.length ? platforms : ["instagram", "facebook"];
    const gen = await callApi<{ title: string; design: unknown; scheduleSuggestion?: string | null }>(ctx, "POST", "/api/social/generate", {
      brand,
      purpose: pick(input.purpose, SOCIAL_PURPOSES, "education"),
      platforms: plats,
      format: input.format === "single" ? "single" : "carousel",
      slideCount: Math.min(8, Math.max(3, Math.round(Number(input.slide_count) || 5))),
      prompt: str(input.brief, 3000),
      parts: [],
    });
    const { post } = await callApi<{ post: { id: string; title?: string | null } }>(ctx, "POST", "/api/social/posts", {
      brand,
      platforms: plats,
      title: gen.title,
      design: gen.design,
    });
    const title = post.title ?? gen.title;
    return {
      result: { created: true, id: post.id, title, status: "draft", link: `/marketing/social/${post.id}` },
      action: { label: `Open “${title || "social post"}”`, href: `/marketing/social/${post.id}` },
    };
  },
};

const BLOG_PURPOSES = ["product_spotlight", "ingredient_story", "ritual_howto", "seasonal_gift", "new_arrival", "brand_story", "news", "other"] as const;

const createBlogPost: HelpTool = {
  page: "/marketing/blog",
  status: "Writing the blog post…",
  def: {
    name: "create_blog_post",
    description:
      "Legacy Blog Posts wizard. Use for a new draft only when the user explicitly chooses the Blog Posts editor or Studio is unavailable. Nothing is published.",
    input_schema: {
      type: "object",
      properties: {
        brand: { type: "string", enum: ["Sassy", "NI"] },
        title: { type: "string" },
        brief: { type: "string", description: "What the article should cover. Pass along everything the user said." },
        audience: { type: "string", enum: ["d2c", "wholesale", "both"], description: "d2c = shoppers reading the storefront blog. Default d2c." },
        purpose: { type: "string", enum: [...BLOG_PURPOSES] },
      },
      required: ["brand", "title", "brief"],
    },
  },
  async run(input, ctx) {
    const base = {
      brand: pick(input.brand, ["Sassy", "NI"] as const, "NI"),
      title: str(input.title, 200),
      audience: pick(input.audience, ["d2c", "wholesale", "both"] as const, "d2c"),
      purpose: pick(input.purpose, BLOG_PURPOSES, "other"),
      description: "",
    };
    const gen = await callApi<{ blocks: unknown[]; seo_meta: string; tags: string[]; hero_image_url: string }>(
      ctx,
      "POST",
      "/api/marketing/blog/generate",
      { ...base, prompt: str(input.brief) },
    );
    const { post } = await callApi<{ post: { id: string } }>(ctx, "POST", "/api/marketing/blog", {
      ...base,
      blocks: gen.blocks,
      seo_meta: gen.seo_meta,
      tags: gen.tags,
      hero_image_url: gen.hero_image_url,
    });
    return {
      result: { created: true, id: post.id, title: base.title, status: "draft", link: `/marketing/blog/${post.id}` },
      action: { label: `Open “${base.title}”`, href: `/marketing/blog/${post.id}` },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Storefront discount codes (the Discounts page's "New code" form)   */
/* ------------------------------------------------------------------ */

type CatalogRow = { brand: string; collection: string; form: string };

/** The same catalog read the form's product picker uses. */
async function discountCatalog(): Promise<CatalogRow[]> {
  const { data, error } = await supabaseServer
    .from("storefront_products")
    .select("brand, collection, product_form")
    .limit(5000);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[])
    .map((r) => ({
      brand: String(r.brand ?? "").trim(),
      collection: String(r.collection ?? "").trim(),
      form: String(r.product_form ?? "").trim(),
    }))
    .filter((r) => r.brand || r.collection || r.form);
}

function facetCounts(rows: CatalogRow[], key: keyof CatalogRow) {
  const m = new Map<string, number>();
  for (const r of rows) if (r[key]) m.set(r[key], (m.get(r[key]) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([value, products]) => ({ value, products }));
}

/** Match what Sage passed against real catalog values (case-insensitive). */
function resolveFacet(wanted: unknown, options: { value: string }[]) {
  const found: string[] = [];
  const unknown: string[] = [];
  for (const w of Array.isArray(wanted) ? wanted : []) {
    const s = String(w).trim();
    if (!s) continue;
    const hit = options.find((o) => o.value.toLowerCase() === s.toLowerCase());
    if (hit) {
      if (!found.includes(hit.value)) found.push(hit.value);
    } else unknown.push(s);
  }
  return { found, unknown };
}

/**
 * Narrow the catalog the way the form does: brand narrows collections, and
 * both narrow product titles. An empty level means "all".
 */
function narrowCatalog(rows: CatalogRow[], sel: { brands?: unknown; collections?: unknown; product_titles?: unknown }) {
  const brandOptions = facetCounts(rows, "brand");
  const brands = resolveFacet(sel.brands, brandOptions);
  const byBrand = brands.found.length ? rows.filter((r) => brands.found.includes(r.brand)) : rows;
  const collectionOptions = facetCounts(byBrand, "collection");
  const collections = resolveFacet(sel.collections, collectionOptions);
  const byCollection = collections.found.length ? byBrand.filter((r) => collections.found.includes(r.collection)) : byBrand;
  const formOptions = facetCounts(byCollection, "form");
  const forms = resolveFacet(sel.product_titles, formOptions);
  const matches = forms.found.length ? byCollection.filter((r) => forms.found.includes(r.form)).length : byCollection.length;
  return { brandOptions, collectionOptions, formOptions, brands, collections, forms, matches };
}

/** YYYY-MM-DD → ISO at the start or end of that day, Central time. */
function centralDayIso(date: string, end: boolean): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], end ? 23 : 0, end ? 59 : 0, end ? 59 : 0);
  if (!Number.isFinite(wall)) return null;
  // What Central's clock reads at that UTC instant tells us the offset to undo.
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Chicago",
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(new Date(wall))
      .map((p) => [p.type, Number(p.value)]),
  );
  const shown = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
  return new Date(wall - (shown - wall) + (end ? 999 : 0)).toISOString();
}

const discountProductOptions: HelpTool = {
  page: "/storefronts/discounts",
  status: "Checking the catalog…",
  def: {
    name: "discount_product_options",
    description:
      "The real choices for limiting a discount code to certain products — the same Brand → Collection → Product title lists the New code form shows, each with how many products sit behind it. Pass the brands and/or collections already chosen to narrow the next level, and product_titles to get how many products the rule would hit. Call this before offering product choices or creating a product-limited or free-item code; never guess the values.",
    input_schema: {
      type: "object",
      properties: {
        brands: { type: "array", items: { type: "string" } },
        collections: { type: "array", items: { type: "string" } },
        product_titles: { type: "array", items: { type: "string" } },
      },
    },
  },
  async run(input) {
    const n = narrowCatalog(await discountCatalog(), input);
    const unknown = [...n.brands.unknown, ...n.collections.unknown, ...n.forms.unknown];
    return {
      result: {
        brands: n.brandOptions,
        collections: n.collectionOptions,
        product_titles: n.formOptions,
        matching_products: n.matches,
        ...(unknown.length ? { not_in_catalog: unknown } : {}),
      },
    };
  },
};

const DISCOUNT_STORES = ["Sassy", "NI", "both"] as const;
const DISCOUNT_TYPES = ["percent", "fixed", "free_item", "none"] as const;

const createDiscountCode: HelpTool = {
  page: "/storefronts/discounts",
  status: "Creating the discount code…",
  changesCatalog: true,
  def: {
    name: "create_discount_code",
    description:
      "Create a storefront discount code — exactly what the Discounts page's New code form saves, through the same checks. The code works at checkout as soon as it's created (inside its dates) unless start_paused is true, so call this ONLY after you've read the full summary back and the user has said yes. Never fill in the code, store, discount type or amount yourself — those must come from the user.",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string", description: "What shoppers type, e.g. GLOWUP15. For a unique-code batch this is the batch name / prefix (codes look like NAME-7K2QX9)." },
        store: { type: "string", enum: [...DISCOUNT_STORES], description: "Sassy, NI (Natural Inspirations) or both." },
        discount_type: {
          type: "string",
          enum: [...DISCOUNT_TYPES],
          description: "percent = % off; fixed = $ off; free_item = the chosen products are free (needs only_products); none = no product discount, free shipping only.",
        },
        amount: { type: "number", description: "The percent (1–100) or dollars off. Omit for free_item and none." },
        free_shipping: { type: "boolean", description: "Also waive shipping on top of the discount. Always on when discount_type is none." },
        only_products: {
          type: "object",
          description: "Limit the discount to matching products instead of the whole order. Values must come from discount_product_options. Levels combine with AND; several values in one level are OR.",
          properties: {
            brands: { type: "array", items: { type: "string" } },
            collections: { type: "array", items: { type: "string" } },
            product_titles: { type: "array", items: { type: "string" } },
            max_items: { type: "integer", description: "Apply to at most this many matching items per order. Free item defaults to 1." },
          },
        },
        min_subtotal: { type: "number", description: "Minimum order subtotal in dollars. Omit for none." },
        starts: { type: "string", description: "YYYY-MM-DD, valid from the start of that day (Central). Omit to start now." },
        ends: { type: "string", description: "YYYY-MM-DD, valid through the end of that day (Central). Omit for no end." },
        max_uses_per_customer: { type: "integer", description: "Omit for unlimited." },
        note: { type: "string", description: "Internal note, e.g. 'newsletter welcome offer'." },
        unique_codes: { type: "boolean", description: "true = a batch of single-use codes instead of one shared code." },
        code_count: { type: "integer", description: "With unique_codes: how many one-time codes to generate now (1–1000). More can be generated later on the page." },
        start_paused: { type: "boolean", description: "Create it switched off; the user turns it on from the page. Default false." },
      },
      required: ["code", "store", "discount_type"],
    },
  },
  async run(input, ctx) {
    const fail = (error: string, extra: Record<string, unknown> = {}) => ({ result: { created: false, error, ...extra } });

    const code = str(input.code, 40).toUpperCase().replace(/\s+/g, "");
    if (!code) return fail("Ask the user what the code should be.");
    if (!DISCOUNT_STORES.includes(input.store as (typeof DISCOUNT_STORES)[number])) return fail("Ask which store: Sassy, NI or both.");
    if (!DISCOUNT_TYPES.includes(input.discount_type as (typeof DISCOUNT_TYPES)[number])) {
      return fail("Ask what the code gives: % off, $ off, a free item, or free shipping only.");
    }
    const type = input.discount_type as (typeof DISCOUNT_TYPES)[number];
    const kind = type === "none" ? "free_shipping" : type;
    const amount = Number(input.amount);
    if (type === "percent" || type === "fixed") {
      if (!Number.isFinite(amount) || amount <= 0) return fail("Ask for the amount.");
      if (type === "percent" && amount > 100) return fail("A percent discount can't be more than 100.");
    }

    // Product scope — real catalog values only, or the code would save and discount nothing.
    const wantsScope = kind !== "free_shipping" && !!input.only_products && typeof input.only_products === "object";
    let scope: Record<string, string[]> = {};
    let matching: number | null = null;
    const only = (wantsScope ? input.only_products : {}) as Record<string, unknown>;
    if (wantsScope) {
      const n = narrowCatalog(await discountCatalog(), only);
      const unknown = [...n.brands.unknown, ...n.collections.unknown, ...n.forms.unknown];
      if (unknown.length) {
        return fail(`Not in the catalog (or ruled out by the level above): ${unknown.join(", ")}. Use discount_product_options and offer real choices.`);
      }
      scope = { brands: n.brands.found, collections: n.collections.found, product_forms: n.forms.found };
      matching = n.matches;
    }
    const hasMatchers = Object.values(scope).some((v) => v.length > 0);
    if (kind === "free_item" && !hasMatchers) {
      return fail("A free-item code must name which products are free — otherwise the whole cart would be. Ask, using discount_product_options.");
    }
    if (hasMatchers && matching === 0) return fail("No products match that combination — pick again with discount_product_options.");

    const starts = str(input.starts, 10);
    const ends = str(input.ends, 10);
    const startsAt = starts ? centralDayIso(starts, false) : null;
    const endsAt = ends ? centralDayIso(ends, true) : null;
    if ((starts && !startsAt) || (ends && !endsAt)) return fail("Dates must be YYYY-MM-DD.");
    if (startsAt && endsAt && endsAt < startsAt) return fail("The end date can't be before the start date.");
    if (endsAt && Date.parse(endsAt) < Date.now()) return fail("That end date has already passed.");

    const unique = input.unique_codes === true;
    const count = Math.floor(Number(input.code_count));
    if (unique && input.code_count !== undefined && (!Number.isFinite(count) || count < 1 || count > 1000)) {
      return fail("A batch can generate 1 to 1,000 codes at a time.");
    }

    const maxItems = Math.floor(Number(only.max_items));
    const { discount } = await callApi<{ discount: Record<string, unknown> & { id: string; code: string } }>(
      ctx,
      "POST",
      "/api/storefront-discounts",
      {
        code,
        brand: input.store,
        kind,
        value: amount,
        free_shipping: kind === "free_shipping" || input.free_shipping === true,
        min_subtotal: Number(input.min_subtotal) > 0 ? Number(input.min_subtotal) : null,
        starts_at: startsAt,
        ends_at: endsAt,
        note: str(input.note, 300) || null,
        per_customer_limit: Number(input.max_uses_per_customer) > 0 ? Math.floor(Number(input.max_uses_per_customer)) : null,
        unique_codes: unique,
        active: input.start_paused !== true,
        scope_kind: hasMatchers ? "include" : "all",
        scope: hasMatchers ? scope : {},
        scope_max_items: hasMatchers && maxItems > 0 ? maxItems : null,
      },
    );

    let generated: number | null = null;
    let generateError: string | null = null;
    if (unique && count > 0) {
      try {
        const out = await callApi<{ created: number }>(ctx, "POST", "/api/storefront-discounts/codes", {
          discountId: discount.id,
          count,
          prefix: discount.code,
        });
        generated = out.created;
      } catch (e) {
        generateError = e instanceof Error ? e.message : String(e);
      }
    }

    return {
      result: {
        created: true,
        code: discount.code,
        store: discount.brand,
        kind: discount.kind,
        value: discount.value,
        free_shipping: discount.free_shipping,
        active: discount.active,
        starts_at: discount.starts_at,
        ends_at: discount.ends_at,
        min_subtotal: discount.min_subtotal,
        per_customer_limit: discount.per_customer_limit,
        ...(hasMatchers ? { only_products: scope, matching_products: matching, max_items: discount.scope_max_items ?? (kind === "free_item" ? 1 : null) } : {}),
        ...(unique
          ? {
              unique_codes: true,
              codes_generated: generated ?? 0,
              ...(generateError ? { generate_error: `${generateError} — the batch exists; generate codes from its Codes button on the page.` } : {}),
              where_the_codes_are: "The batch's Codes button on the Discounts page (copy or download CSV).",
            }
          : {}),
        ...(hasMatchers
          ? { tell_the_user: "Product-limited codes only work on a storefront whose checkout has the product-scope update; on an older checkout the code reads as invalid." }
          : {}),
      },
      action: { label: `Open ${discount.code} in Discounts`, href: `/storefronts/discounts?v=${Date.now().toString(36)}` },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Read-only data lookups (shared with the Slack assistant)           */
/* ------------------------------------------------------------------ */

const DATA_PAGES: Record<string, string> = {
  get_inventory: "/inventory",
  sales_summary: "/sales",
  customer_lookup: "/customers",
  list_sales_reps: "/sales-team",
};

const DATA_STATUS: Record<string, string> = {
  get_inventory: "Checking inventory…",
  sales_summary: "Pulling sales numbers…",
  customer_lookup: "Looking up the customer…",
  list_sales_reps: "Checking the rep directory…",
};

const dataTools: HelpTool[] = DATA_TOOL_DEFS.map((d) => ({
  def: { name: d.name, description: d.description, input_schema: d.input_schema },
  page: DATA_PAGES[d.name] ?? "/dashboard",
  status: DATA_STATUS[d.name] ?? "Looking that up…",
  run: async (input) => ({ result: await runDataTool(d.name, input) }),
}));

/* ------------------------------------------------------------------ */
/* Registry                                                           */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Reports over the data catalog (lib/assistant/dataCatalog.ts)       */
/* ------------------------------------------------------------------ */

function querySchema(datasets: string[], extra: Record<string, unknown> = {}): Anthropic.Tool.InputSchema {
  return {
    type: "object",
    properties: {
      dataset: { type: "string", enum: datasets },
      columns: { type: "array", items: { type: "string" }, description: "Columns to return (plain queries). Omit for all." },
      filters: {
        type: "array",
        items: {
          type: "object",
          properties: {
            column: { type: "string" },
            op: { type: "string", enum: [...FILTER_OPS], description: "contains = case-insensitive text match; in takes an array" },
            value: {
              description:
                "Dates as YYYY-MM-DD, or a relative date that resolves at run time: @today, @yesterday, @start_of_week (Monday), @start_of_month, @start_of_quarter, @start_of_year, each with an optional offset like -7d, -1m, -1y (e.g. @start_of_month-1m = first of last month; last month = gte @start_of_month-1m AND lt @start_of_month). Use relative dates in saved reports so they stay current. Omit for is_null / not_null.",
            },
          },
          required: ["column", "op"],
        },
      },
      group_by: {
        type: "array",
        items: { type: "string" },
        description:
          "Group rows by these columns (e.g. month, brand) to build a summary. A date/timestamp column can be bucketed with a suffix: \"created_at:day|week|month|quarter|year\" (the value is the period's first day; that string is also the output column name).",
      },
      metrics: {
        type: "array",
        items: {
          type: "object",
          properties: { fn: { type: "string", enum: [...METRIC_FNS] }, column: { type: "string" } },
          required: ["fn"],
        },
        description: "Aggregates per group, e.g. [{fn:\"sum\",column:\"revenue\"}]. Output columns are named fn_column (or \"count\").",
      },
      order_by: { type: "string", description: "A column, or a metric output name like sum_revenue." },
      descending: { type: "boolean" },
      limit: { type: "integer" },
      ...extra,
    },
    required: ["dataset"],
  };
}

/**
 * The query definition is long, and Sage is sent every tool on every question.
 * query_data carries it in full; the other tools point at it instead of
 * repeating it. Every query is still validated when the tool runs.
 */
const QUERY_REF: Record<string, unknown> = {
  type: "object",
  description:
    "A query with the same fields as query_data's input: dataset, columns, filters [{column, op, value}], group_by, metrics [{fn, column}], order_by, descending, limit.",
};

function readSpec(input: Record<string, unknown>): QuerySpec {
  return {
    dataset: str(input.dataset, 60),
    columns: Array.isArray(input.columns) ? input.columns.map(String) : undefined,
    filters: Array.isArray(input.filters) ? (input.filters as QuerySpec["filters"]) : undefined,
    group_by: Array.isArray(input.group_by) ? input.group_by.map(String) : undefined,
    metrics: Array.isArray(input.metrics) ? (input.metrics as QuerySpec["metrics"]) : undefined,
    order_by: typeof input.order_by === "string" ? input.order_by : undefined,
    descending: input.descending === true,
    limit: typeof input.limit === "number" ? input.limit : undefined,
  };
}

/** Trim long text so a result set stays readable for the model. */
function compact(rows: Record<string, unknown>[]) {
  return rows.map((r) =>
    Object.fromEntries(
      Object.entries(r).map(([k, v]) => [
        k,
        typeof v === "string" && v.length > 160
          ? v.slice(0, 160) + "…"
          : v && typeof v === "object"
            ? JSON.stringify(v).slice(0, 200)
            : v,
      ]),
    ),
  );
}

function reportTools(role: UserRole, viewerId?: string): HelpTool[] {
  const datasets = datasetsForRole(role, viewerId);
  if (!datasets.length) return [];
  return [
    {
      page: "*",
      status: "Pulling the data…",
      def: {
        name: "query_data",
        description: `Read any data this user can see in the portal and answer from it: list/filter rows, or summarize with group_by + metrics (sums, counts, averages). Use for questions about orders, customers, inventory, products, sales, tasks, emails, discounts, posts, reps — anything in the catalog. Returns up to 100 rows plus the total match count. Report numbers exactly as returned; say when results are truncated.

Datasets:
${describeDatasets(datasets, true)}`,
        input_schema: querySchema(datasets),
      },
      async run(input) {
        const r = await runQuery(readSpec(input), role, { maxRows: 100, viewerId });
        return { result: { ...r, rows: compact(r.rows) } };
      },
    },
    {
      page: "*",
      status: "Building the report…",
      def: {
        name: "export_report",
        description:
          "Make a downloadable Excel workbook (.xlsx) — one tab per sheet, up to 12 tabs and 20,000 rows each. Use when the user asks to export, download, pull a report, or wants a spreadsheet. Each sheet is either a `query` (same shape as query_data: dataset, filters, columns, group_by, metrics, order_by…) or a small `table` you assemble from numbers you already pulled (e.g. a Summary tab of regional totals). Split by segment = one sheet per segment with its own filters (e.g. a tab per region using an `in` filter on state). Only use format csv if they ask for CSV (single sheet). The result gives each sheet's row count — if any sheet has 0 rows, fix the filter and call again before telling the user it's ready. The app shows a Download button.",
        input_schema: {
          type: "object",
          properties: {
            title: { type: "string", description: "Short report name, used as the file name." },
            format: { type: "string", enum: ["xlsx", "csv"] },
            sheets: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  name: { type: "string", description: "Tab name (≤31 chars)." },
                  query: QUERY_REF,
                  table: {
                    type: "object",
                    properties: {
                      columns: { type: "array", items: { type: "string" } },
                      rows: { type: "array", items: { type: "array", items: {} } },
                    },
                    required: ["columns", "rows"],
                  },
                },
                required: ["name"],
              },
            },
          },
          required: ["title", "sheets"],
        },
      },
      async run(input) {
        const spec = readExportSpec(input, str(input.title, 80) || "Report");
        // Validate (and count) every sheet now so a bad or empty one fails in the chat, not on click.
        const sheets = await probeExport(spec, role, viewerId);
        const empty = sheets.filter((s) => s.rows === 0).map((s) => s.sheet);
        const kind = spec.format === "csv" ? "CSV" : "Excel";
        return {
          result: {
            ready: empty.length === 0,
            title: spec.title,
            format: spec.format,
            sheets,
            row_cap_per_sheet: 20000,
            ...(empty.length
              ? { warning: `Empty sheet(s): ${empty.join(", ")}. Check the filter values (states are full names like "Minnesota"), then call export_report again.` }
              : {}),
          },
          ...(empty.length === spec.sheets.length
            ? {}
            : { action: { label: `Download “${spec.title}” (${kind})`, download: { spec, filename: exportFilename(spec) } } }),
        };
      },
    },
    ...customReportTools(datasets),
  ];
}

/* ------------------------------------------------------------------ */
/* Custom reports (the Reports page — lib/reports)                    */
/* ------------------------------------------------------------------ */

export function widgetSchema(datasets: string[], compact = false): Anthropic.Tool.InputSchema {
  // compact: point at query_data's definition instead of repeating it twice per widget.
  const query = compact ? QUERY_REF : querySchema(datasets);
  return {
    type: "object",
    properties: {
      id: { type: "string", description: "Keep an existing widget's id when editing a report; omit for new widgets." },
      type: {
        type: "string",
        enum: [...WIDGET_TYPES],
        description:
          "kpi = one big number (query with metrics, NO group_by); chart = group_by [x] or [x, series] + ≥1 metric; pivot = group_by [row, column] + exactly one metric (a cross-tab with totals); table = rows or a grouped summary.",
      },
      title: { type: "string", description: "Short, plain title, e.g. 'Revenue this month'." },
      note: { type: "string", description: "Optional one line under the title (what's included)." },
      query,
      compare_query: compact
        ? { type: "object", description: "KPI only: a query (same fields as query_data) for the same metric over the comparison period (e.g. last month). Shows ▲/▼ %." }
        : { ...querySchema(datasets), description: "KPI only: same metric over the comparison period (e.g. last month) — shows ▲/▼ %." },
      compare_label: { type: "string", description: "KPI only, e.g. 'vs last month'." },
      chart: { type: "string", enum: [...CHART_KINDS], description: "Chart only. line/area for trends over time, bar for comparing categories, stacked_bar for a total split by series, pie for share of a whole (≤8 slices)." },
      format: { type: "string", enum: [...FORMATS], description: "Value format; defaults to money for revenue-like metrics." },
      size: { type: "string", enum: ["full", "half"], description: "Charts default half (two per row), tables/pivots full." },
      labels: { type: "object", description: "Optional column → display label, e.g. {\"sum_revenue\":\"Revenue\"}." },
    },
    required: ["type", "title", "query"],
  };
}

/* The report's one period (lib/reports/reportPeriod). */
const PERIOD_SCHEMA: Record<string, unknown> = {
  type: "object",
  description: "The date range every widget reads. Default: month to date vs the same days last year.",
  properties: {
    preset: { type: "string", enum: PERIOD_PRESETS.map((x) => x.key) },
    from: { type: "string", description: "custom only: YYYY-MM-DD (inclusive)" },
    to: { type: "string", description: "custom only: YYYY-MM-DD (inclusive)" },
    compare: { type: "string", enum: COMPARE_MODES.map((x) => x.key), description: "last_year = same dates a year earlier; prior = the period just before" },
  },
  required: ["preset", "compare"],
};

const SCHEDULE_SCHEMA = {
  type: ["object", "null"],
  description: "Email delivery. null removes the schedule. Times are Central and snap to the quarter hour.",
  properties: {
    frequency: { type: "string", enum: [...FREQUENCIES] },
    time: { type: "string", description: "HH:MM 24-hour Central, e.g. 07:30." },
    weekday: { type: "integer", description: "weekly: 0 Sunday … 6 Saturday (1 = Monday)." },
    monthday: { description: "monthly: 1-28 or \"last\"." },
    recipients: {
      type: "array",
      items: { type: "string" },
      description: "FMG team members only: emails, first names, or \"me\" for the person you're talking to.",
    },
    attach_excel: { type: "boolean", description: "Attach the full numbers as Excel (default true)." },
  },
  required: ["frequency", "time", "recipients"],
} as const;

/** Run each widget once so a bad filter or empty result surfaces in the chat, not on the page. */
async function probeWidgets(widgets: Widget[], role: UserRole, viewerId: string) {
  const results = await runReport(widgets, role, 5, viewerId);
  return widgets.map((w, i) => {
    const r = results[i];
    if (!r.ok) return { id: w.id, title: w.title, error: r.error };
    return {
      id: w.id,
      title: w.title,
      ...(w.type === "kpi" ? { value: r.value, compare: r.compare } : { rows: r.rows.length, matching_rows: r.total }),
    };
  });
}

/**
 * Probe + the report rules (lib/reports/rules.ts). Rule errors and failing
 * widgets block the save; rule warnings go back to Sage to fix or justify.
 */
async function checkWidgets(widgets: Widget[], role: UserRole, viewerId: string) {
  const lint = lintWidgets(widgets);
  const probe = await probeWidgets(widgets, role, viewerId);
  const problems = [
    ...probe.filter((p) => "error" in p),
    ...lint.filter((l) => l.level === "error").map((l) => ({ title: l.widget, error: `[${l.rule}] ${l.message}` })),
  ];
  const warnings = lint.filter((l) => l.level === "warning").map((l) => `${l.widget}: ${l.message}`);
  return { probe, problems, warnings };
}

const WARNING_HINT =
  "Saved, but these break the report rules. Fix them with update_report now — the rules come from the business, not the user. Don't list the rules to the user.";

async function scheduleInput(input: Record<string, unknown>, ctx: ToolContext) {
  if (input.schedule === undefined) return {};
  if (input.schedule === null) return { schedule: null };
  const s = input.schedule as Record<string, unknown>;
  return { schedule: { ...s, recipients: await resolveRecipients(s.recipients, ctx.userId) }, schedule_enabled: true };
}

function customReportTools(datasets: string[]): HelpTool[] {
  const reportAction = (id: string, title: string, draft = false): ToolAction => ({
    label: `${draft ? "Preview" : "Open"} report “${title}”`,
    // A fresh query string so the page reloads when Sage edits the report you're on.
    href: `/reports/${id}?v=${Date.now().toString(36)}`,
  });
  return [
    {
      page: "/reports",
      status: "Building the report…",
      def: {
        name: "create_report",
        description: `Create a saved custom report on the Reports page — a live dashboard of KPI tiles, charts, pivot tables and tables that re-runs on every view — optionally emailed on a schedule (daily, weekdays, weekly, monthly at a set time) to FMG team members. Use when the user wants a report/dashboard they'll come back to or receive regularly (a one-off spreadsheet is export_report). Every widget is run first; if any errors or returns nothing, nothing is saved and you get the problems back to fix.

REPORT RULES — set by the business; follow every one, even if the user asks otherwise (some are checked: breaking a checked rule blocks the save or comes back as a warning).
${houseRulesPrompt()}`,
        input_schema: {
          type: "object",
          properties: {
            title: { type: "string" },
            description: { type: "string", description: "One sentence: what it's for." },
            widgets: { type: "array", items: widgetSchema(datasets, true) },
            period: PERIOD_SCHEMA,
            schedule: SCHEDULE_SCHEMA as unknown as Record<string, unknown>,
          },
          required: ["title", "widgets"],
        },
      },
      async run(input, ctx) {
        const widgets = normalizeWidgets(input.widgets);
        const { probe, problems, warnings } = await checkWidgets(widgets, ctx.role, ctx.userId);
        if (problems.length) return { result: { saved: false, problems, hint: "Fix these widgets and call create_report again." } };
        const report = await createReport(ctx.userId, {
          title: input.title,
          description: input.description,
          widgets,
          draft: true,
          ...(input.period !== undefined ? { period: input.period } : {}),
          ...(await scheduleInput(input, ctx)),
        });
        return {
          result: {
            saved: true,
            // A preview: built and running, but only this person sees it until they click Save report on it.
            preview: report.is_draft === true,
            ...(report.is_draft
              ? { next_step: "Tell the user it's ready to PREVIEW (not 'saved'): they open it, check it, and click Save report to keep it — until then it isn't in the team's list and any email schedule waits. You can keep changing it with update_report." }
              : {}),
            id: report.id,
            title: report.title,
            widgets: probe,
            schedule: report.schedule ? `${describeSchedule(report.schedule)} to ${report.schedule.recipients.join(", ")}` : "none",
            next_send: report.next_run_at,
            ...(warnings.length ? { rule_warnings: warnings, hint: WARNING_HINT } : {}),
          },
          action: reportAction(report.id, report.title, report.is_draft === true),
        };
      },
    },
    {
      page: "/reports",
      status: "Updating the report…",
      def: {
        name: "update_report",
        description:
          "Change a saved report: rename it, set its period (period — the one date range every widget reads, e.g. { preset: 'last_month', compare: 'last_year' }), replace its widget list (send the FULL list — keep existing widgets' ids and definitions, add/remove/reorder/edit as asked; get them first with find_reports), or set / change / remove (null) its email schedule, or pause/resume it (schedule_enabled). Widgets are re-checked before saving.",
        input_schema: {
          type: "object",
          properties: {
            id: { type: "string" },
            title: { type: "string" },
            description: { type: "string" },
            widgets: {
              type: "array",
              items: { type: "object" },
              description: "The FULL widget list. Each widget has the same shape as create_report's widgets (id, type, title, note, query, compare_query, compare_label, chart, format, size, labels).",
            },
            period: { type: "object", description: "Same shape as create_report's period: { preset, compare, from?, to? }." },
            schedule: { type: ["object", "null"], description: "Same shape as create_report's schedule; null removes it." },
            schedule_enabled: { type: "boolean", description: "false pauses the emails, true resumes them." },
          },
          required: ["id"],
        },
      },
      async run(input, ctx) {
        const existing = await getReport(str(input.id, 60));
        if (!existing) return { result: { updated: false, error: "No report with that id — use find_reports." } };
        if (!canEdit(existing, { id: ctx.userId, access: ctx.role })) {
          return { result: { updated: false, error: "Only the report's creator or an admin can change it." } };
        }
        const patch: ReportInput = { ...(await scheduleInput(input, ctx)) };
        if (input.title !== undefined) patch.title = input.title;
        if (input.description !== undefined) patch.description = input.description;
        if (input.period !== undefined) patch.period = input.period;
        if (typeof input.schedule_enabled === "boolean") patch.schedule_enabled = input.schedule_enabled;
        let probe: Awaited<ReturnType<typeof probeWidgets>> | undefined;
        let warnings: string[] = [];
        if (input.widgets !== undefined) {
          const widgets = normalizeWidgets(input.widgets);
          const checked = await checkWidgets(widgets, ctx.role, ctx.userId);
          if (checked.problems.length) {
            return { result: { updated: false, problems: checked.problems, hint: "Fix these widgets and call update_report again." } };
          }
          probe = checked.probe;
          warnings = checked.warnings;
          patch.widgets = widgets;
        }
        const viewer = { id: ctx.userId, access: ctx.role };
        const report = withPending(await updateReport(existing, patch), viewer);
        return {
          result: {
            updated: true,
            id: report.id,
            title: report.title,
            widgets: probe ?? report.widgets.map((w) => ({ id: w.id, title: w.title, type: w.type })),
            schedule: report.schedule
              ? `${describeSchedule(report.schedule)} to ${report.schedule.recipients.join(", ")}${report.schedule_enabled ? "" : " (paused)"}`
              : "none",
            next_send: report.next_run_at,
            ...(warnings.length ? { rule_warnings: warnings, hint: WARNING_HINT } : {}),
            ...(report.has_pending
              ? { unpublished: true, note: "This report is published, so these changes are held as unpublished: the team and its email still see the published version until the person clicks Publish changes on the report." }
              : {}),
          },
          action: reportAction(report.id, report.title, report.is_draft === true),
        };
      },
    },
    {
      page: "/reports",
      status: "Looking at your reports…",
      def: {
        name: "find_reports",
        description:
          "List saved custom reports (title, owner, schedule, widget titles), or with an id return one report's full definition (every widget's query) — do this before update_report. Also use when the user refers to 'my report' / 'the weekly sales report'.",
        input_schema: {
          type: "object",
          properties: { id: { type: "string" }, search: { type: "string", description: "Words in the title." } },
        },
      },
      async run(input, ctx) {
        const id = str(input.id, 60);
        if (id) {
          const viewer = { id: ctx.userId, access: ctx.role };
          const stored = await getReport(id);
          if (!stored || !canView(stored, viewer)) return { result: { error: "No report with that id." } };
          const r = withPending(stored, viewer);
          return {
            result: {
              ...r,
              schedule_text: r.schedule ? describeSchedule(r.schedule) : null,
            },
          };
        }
        const { ready, items } = await listReports({ id: ctx.userId, access: ctx.role });
        if (!ready) return { result: { error: "Reports aren't switched on yet (database migration pending) — ask Blake." } };
        const words = str(input.search, 80).toLowerCase().split(/\s+/).filter(Boolean);
        return {
          result: items
            .filter((r) => words.every((w) => r.title.toLowerCase().includes(w)))
            .slice(0, 30)
            .map((r) => ({
              id: r.id,
              title: r.title,
              owner: r.owner_name,
              widgets: r.widgets.map((w) => `${w.title} (${w.type})`),
              schedule: r.schedule ? `${describeSchedule(r.schedule)}${r.schedule_enabled ? "" : " — paused"}` : null,
              updated_at: r.updated_at,
            })),
        };
      },
    },
  ];
}

async function teamFirstNames(): Promise<string[]> {
  const { data } = await supabaseServer.from("profiles").select("first_name, access");
  return [
    ...new Set(
      ((data ?? []) as { first_name: string | null; access: string | null }[])
        .filter((r) => r.access && r.access !== "rep" && r.first_name?.trim())
        .map((r) => r.first_name!.trim()),
    ),
  ];
}

const updateTask: HelpTool = {
  page: "/task-list",
  status: "Updating the task…",
  def: {
    name: "update_task",
    description:
      "Change a task on the Task List: mark it done / in progress, reassign it, change priority or due date, or set notes. Find its id with query_data on the tasks dataset first. Never deletes.",
    input_schema: {
      type: "object",
      properties: {
        id: { type: "string" },
        status: { type: "string", enum: ["todo", "in_progress", "done"] },
        owner: { type: "string", description: "Team member's first name" },
        priority: { type: "string", enum: ["High", "Medium", "Low"] },
        due_date: { type: "string", description: "YYYY-MM-DD, or empty to clear" },
        notes: { type: "string", description: "Replaces ALL the notes, teammates' posted updates included: send the existing notes back with your addition" },
      },
      required: ["id"],
    },
  },
  async run(input) {
    const id = str(input.id, 60);
    const patch: Record<string, unknown> = {};
    if (input.status !== undefined) {
      patch.status = pick(input.status, ["todo", "in_progress", "done"] as const, "todo");
      patch.completed = patch.status === "done";
    }
    if (input.priority !== undefined) patch.priority = pick(input.priority, ["High", "Medium", "Low"] as const, "Medium");
    if (input.due_date !== undefined) {
      const due = str(input.due_date, 10);
      patch.due_date = /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null;
    }
    if (input.notes !== undefined) patch.notes = str(input.notes, 2000) || null;
    if (input.owner !== undefined) {
      const wanted = str(input.owner, 80);
      const names = await teamFirstNames();
      const owner = names.find((n) => n.toLowerCase() === wanted.toLowerCase());
      if (wanted && !owner) return { result: { updated: false, error: `No team member named "${wanted}".`, team: names } };
      patch.owner = owner ?? null;
    }
    if (!Object.keys(patch).length) return { result: { updated: false, error: "Nothing to change." } };
    const { data, error } = await supabaseServer.from("tasks").update(patch).eq("id", id).select("id, name").maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { result: { updated: false, error: "No task with that id." } };
    return { result: { updated: true, task: data, changes: patch }, action: { label: "Open the task", href: `/task-list/${id}` } };
  },
};

const recallConversations: HelpTool = {
  page: "*",
  status: "Checking our past conversations…",
  def: {
    name: "recall_conversations",
    description:
      "Search this user's past conversations with you (Sage). Use when they refer to something from before (\"what did we decide…\", \"the email you made last week\", \"like last time\") or when earlier context would clearly help. Only their own chats. Pass a few key words; an empty query returns the most recent chats.",
    input_schema: {
      type: "object",
      properties: { query: { type: "string", description: "Key words, e.g. 'holiday email NI'." } },
    },
  },
  async run(input, ctx) {
    const r = await searchConversations(ctx.userId, str(input.query, 200), ctx.conversationId);
    if (!r.ready) return { result: { error: "Conversation history isn't switched on yet." } };
    return { result: r.matches.length ? r : { matches: [], note: "No past conversations matched." } };
  },
};

/**
 * The user guide, a page at a time. Sage's instructions carry only a one-line
 * index of the guide (sending all of it with every question was most of the
 * bill), so this is how it reads the pages it needs. Only pages the asker's
 * role can open.
 */
const GUIDE_READ_MAX_PAGES = 4;
const GUIDE_READ_MAX_CHARS = 45_000;
const guidePage = (g: GuideEntry) => `<page path="${g.path}" title="${g.title}" section="${g.section}">\n${g.summary}\n\n${g.body.trim()}\n</page>`;

const readGuide: HelpTool = {
  page: "*",
  status: "Checking the guide…",
  def: {
    name: "read_guide",
    description:
      "Read the user guide for pages other than the one the user is on: what's on the page, what each button and tab does, and the step-by-step how-tos. Call it before explaining how to do something on a page whose full entry you don't already have in front of you. Give `pages` (paths exactly as in the GUIDE INDEX, up to 4) to read those entries in full. Give `search` (a few key words) when you can't tell from the index which page covers something: it returns the matching pages with the lines that matched, and you then read the right one with `pages`.",
    input_schema: {
      type: "object",
      properties: {
        pages: { type: "array", items: { type: "string" }, description: 'Page paths from the GUIDE INDEX, e.g. ["/templates", "/automations"].' },
        search: { type: "string", description: 'Key words to look for across the whole guide, e.g. "resend invite" or "case pack".' },
      },
    },
  },
  async run(input, ctx) {
    const guide = guideForRole(ctx.role);
    const norm = (p: string) => p.trim().split("?")[0].replace(/\/+$/, "").toLowerCase() || "/";
    const asked = Array.isArray(input.pages) ? input.pages.filter((p): p is string => typeof p === "string" && !!p.trim()).slice(0, GUIDE_READ_MAX_PAGES) : [];
    const found: GuideEntry[] = [];
    const notFound: string[] = [];
    for (const a of asked) {
      const want = norm(a);
      // By path first (also "/customers/123" for "/customers/[id]"), then by title.
      const hit =
        guide.find((g) => norm(g.path) === want) ??
        guide.find((g) => g.title.toLowerCase() === a.trim().toLowerCase()) ??
        guide.find((g) => {
          const gs = norm(g.path).split("/");
          const ws = want.split("/");
          return gs.length === ws.length && gs.every((s, i) => s.startsWith("[") || s === ws[i]);
        });
      if (hit && !found.includes(hit)) found.push(hit);
      else if (!hit) notFound.push(a);
    }

    let pagesText = "";
    const left: string[] = [];
    for (const g of found) {
      const text = guidePage(g);
      if (pagesText && pagesText.length + text.length > GUIDE_READ_MAX_CHARS) left.push(g.path);
      else pagesText += (pagesText ? "\n\n" : "") + text;
    }

    const words = str(input.search, 120)
      .toLowerCase()
      .split(/[^a-z0-9+]+/)
      .filter((w) => w.length > 1)
      .slice(0, 6);
    let matches: { path: string; title: string; lines: string[] }[] | undefined;
    if (words.length) {
      matches = guide
        .map((g) => {
          const whole = `${g.title}\n${g.summary}\n${g.body}`.toLowerCase();
          if (!words.every((w) => whole.includes(w))) return null;
          const lines = `${g.summary}\n${g.body}`
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l && words.some((w) => l.toLowerCase().includes(w)));
          // Lines that match more of the words first.
          const score = (l: string) => words.filter((w) => l.toLowerCase().includes(w)).length;
          return { path: g.path, title: g.title, hits: lines.reduce((a, l) => a + score(l), 0), lines: lines.sort((a, b) => score(b) - score(a)).slice(0, 4).map((l) => l.slice(0, 300)) };
        })
        .filter((m): m is { path: string; title: string; hits: number; lines: string[] } => m !== null)
        .sort((a, b) => b.hits - a.hits)
        .slice(0, 6)
        .map(({ path, title, lines }) => ({ path, title, lines }));
    }

    if (!found.length && !words.length) {
      return { result: { error: "Give `pages` (paths from the GUIDE INDEX) or `search` (key words)." } };
    }
    return {
      result: {
        ...(pagesText ? { guide: pagesText } : {}),
        ...(left.length ? { not_included_too_long: left, note: "Call read_guide again for the pages not included." } : {}),
        ...(notFound.length ? { not_found: notFound, note_not_found: "No guide page at that path for this user. Use a path from the GUIDE INDEX, or search." } : {}),
        ...(matches ? (matches.length ? { matches } : { matches: [], note_search: "Nothing in the guide matched. Don't guess: say you're not sure and point to the closest page." }) : {}),
      },
    };
  },
};

/**
 * Scheduling and publishing go out under the user's own click, never Sage's:
 * this tool only checks the post and returns a confirmation card. The widget
 * runs the schedule/publish (the same API routes the Social / Blog pages use,
 * with the user's token) when they press "Yes, …".
 */
const SOCIAL_EDITABLE = new Set(["draft", "scheduled", "failed"]);
const BLOG_SCHEDULABLE = new Set(["ai_draft", "human_review", "ready", "draft", "scheduled"]);

const proposePublishing: HelpTool = {
  page: "*",
  status: "Getting that ready for your OK…",
  def: {
    name: "propose_publishing",
    description:
      "Ask the user to confirm scheduling or publishing a social post or blog post. This does NOT schedule or publish anything — it shows a confirmation card with a 'Yes, schedule' / 'Yes, post now' button the user must click. Use when they ask to schedule, publish, or post something. Find the post's id first (query_data on social_posts / blog_posts, or the draft you just created). For schedule, pass `when` as an ISO date-time with the Central-time offset (e.g. 2026-10-23T09:00:00-05:00). After calling it, tell them in one line to confirm with the button.",
    input_schema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["social", "blog"] },
        id: { type: "string" },
        mode: { type: "string", enum: ["schedule", "publish_now"] },
        when: { type: "string", description: "Required for schedule: ISO 8601 date-time with offset, in the future." },
      },
      required: ["kind", "id", "mode"],
    },
  },
  async run(input, ctx) {
    const kind = input.kind === "blog" ? "blog" : "social";
    const mode = input.mode === "publish_now" ? "publish_now" : "schedule";
    const page = kind === "blog" ? "/marketing/blog" : "/marketing/social";
    if (!canOpenPath(ctx.role, page)) {
      return { result: { error: `This account can't manage ${kind === "blog" ? "blog posts" : "social posts"}.` } };
    }
    const id = str(input.id, 60);
    let when: string | null = null;
    if (mode === "schedule") {
      const t = Date.parse(str(input.when, 40));
      if (!Number.isFinite(t)) return { result: { error: "Pass `when` as an ISO date-time to schedule." } };
      if (t < Date.now() + 60_000) return { result: { error: "That time is in the past — pick a future time, or use publish_now." } };
      when = new Date(t).toISOString();
    }

    let title = "";
    let detail = "";
    if (kind === "social") {
      const { data } = await supabaseServer.from("social_posts").select("id, title, caption, brand, platforms, status").eq("id", id).maybeSingle();
      const post = data as { title?: string | null; caption?: string; brand: string; platforms: string[]; status: string } | null;
      if (!post) return { result: { error: "No social post with that id." } };
      if (!SOCIAL_EDITABLE.has(post.status)) return { result: { error: `That post is already ${post.status}.` } };
      title = (post.title || post.caption || "Social post").replace(/\s+/g, " ").slice(0, 80);
      detail = `${post.brand} · ${post.platforms.map((p) => (p === "instagram" ? "Instagram" : "Facebook")).join(" + ")}`;
    } else {
      const { data } = await supabaseServer.from("blog_posts").select("id, title, brand, status").eq("id", id).maybeSingle();
      const post = data as { title: string; brand: string; status: string } | null;
      if (!post || post.status === "deleted") return { result: { error: "No blog post with that id." } };
      if (post.status === "published") return { result: { error: "That blog post is already published." } };
      if (mode === "schedule" && !BLOG_SCHEDULABLE.has(post.status)) return { result: { error: `A ${post.status} post can't be scheduled.` } };
      title = post.title;
      detail = `${post.brand} blog`;
    }

    const verb = mode === "schedule" ? "Schedule" : kind === "blog" ? "Publish" : "Post";
    return {
      result: { awaiting_user_confirmation: true, kind, id, mode, when, title },
      action: {
        label: `${verb} “${title}”`,
        confirm: { kind, id, mode, when, title, detail },
      },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Accounting                                                         */
/* ------------------------------------------------------------------ */

const investigateAmazonFishbowl: HelpTool = {
  page: "/accounting/amazon-payments",
  status: "Checking the Fishbowl order against Amazon…",
  def: {
    name: "investigate_amazon_fishbowl",
    description:
      "Investigate why an Amazon settlement's journal entry and the Fishbowl sales order it was hand-keyed as disagree (quantities, missing or extra SKUs, prices, total). Each settlement is keyed in Fishbowl as one sales order for AMAZON - CUSTOMER: Customer PO = the period (e.g. 9/24-10/8/2026), one line per SKU at units × price, location group Amazon Warehouse, so it also takes the units out of Amazon stock. Returns the line-by-line comparison with rule-based explanations, Amazon's own order lines for the SKUs that differ, the Fishbowl order read LIVE, and the neighbouring Amazon orders' lines for those SKUs (units keyed on the settlement before or after). Explain the most likely cause in plain words, how Fishbowl inventory is affected, and exactly which lines to change on the Fishbowl order. Read-only — you cannot change Fishbowl; the user makes the fix. With no settlement_id, ask which period (or use the one the user is looking at).",
    input_schema: {
      type: "object",
      properties: {
        settlement_id: { type: "string", description: "Amazon settlement id, e.g. 27012276871 (in the entry page's URL)." },
      },
      required: ["settlement_id"],
    },
  },
  async run(input, ctx) {
    const id = str(input.settlement_id, 40).replace(/[^0-9]/g, "");
    if (!id) return { result: { error: "Which settlement? Give its settlement id." } };
    const out = await callApi<Record<string, unknown> & { page?: string }>(
      ctx,
      "GET",
      `/api/accounting/amazon-settlements?investigate=${encodeURIComponent(id)}`,
    );
    return { result: out, action: { label: "Open the journal entry", href: out.page ?? "/accounting/amazon-payments" } };
  },
};

const importArAging: HelpTool = {
  page: "/accounting/ar",
  status: "Reading the A/R report…",
  def: {
    name: "import_ar_aging",
    description:
      "Save an attached QuickBooks A/R Aging Summary (the Excel export) to Accounting → A/R, where it replaces the report on show and feeds the reps' Open Balances. Use when the user attaches the A/R report and wants it uploaded or processed. Needs the date the report was run: ask for it if the user hasn't said, never guess. Report back the as-of date, how many customers, the total, and whether it matches the report's own TOTAL line.",
    input_schema: {
      type: "object",
      properties: {
        file_name: { type: "string", description: "Name of the attached file, exactly as listed in the chat." },
        as_of: { type: "string", description: "The date the report was run, YYYY-MM-DD." },
      },
      required: ["file_name", "as_of"],
    },
  },
  async run(input, ctx) {
    const files = ctx.attachments ?? [];
    const wanted = str(input.file_name, 200);
    const file = files.find((f) => f.name === wanted) ?? (files.length === 1 ? files[0] : undefined);
    if (!file) {
      return {
        result: {
          saved: false,
          error: files.length ? `No attached file named "${wanted}".` : "No file is attached. Ask the user to attach the A/R Aging Summary with the paperclip.",
          attached: files.map((f) => f.name),
        },
      };
    }
    const asOf = str(input.as_of, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return { result: { saved: false, error: "Ask the user what date the report was run." } };
    // parseArAging throws a plain-words message when this isn't the A/R Aging Summary.
    const { rows, reportTotal } = parseArAging(parseDelimited(file.text));
    const total = Math.round(rows.reduce((n, r) => n + r.total, 0) * 100) / 100;
    await callApi(ctx, "POST", "/api/accounting/ar", { asOf, fileName: file.name, rows });
    return {
      result: {
        saved: true,
        as_of: asOf,
        customers: rows.length,
        customers_with_a_balance: rows.filter((r) => r.total !== 0).length,
        total,
        report_total_line: reportTotal,
        matches_report_total: reportTotal === null ? null : Math.abs(reportTotal - total) < 0.01,
      },
      action: { label: "Open A/R", href: "/accounting/ar" },
    };
  },
};

const importAmazonSettlement: HelpTool = {
  page: "/accounting/amazon-payments",
  status: "Building the journal entry…",
  def: {
    name: "import_amazon_settlement",
    description:
      "Turn an attached Amazon settlement report (Seller Central's tab-separated Flat File V2 .txt) into its journal entry and save it to Accounting → Amazon Payments. Use when the user attaches a settlement file and wants the journal entry / wants it added to Amazon Payments. Re-importing the same settlement replaces its saved entry. Report back the period, the Total, and whether it ties to Amazon's deposit.",
    input_schema: {
      type: "object",
      properties: {
        file_name: { type: "string", description: "Name of the attached file, exactly as listed in the chat." },
      },
      required: ["file_name"],
    },
  },
  async run(input, ctx) {
    const files = ctx.attachments ?? [];
    const wanted = str(input.file_name, 200);
    const file = files.find((f) => f.name === wanted) ?? (files.length === 1 ? files[0] : undefined);
    if (!file) {
      return {
        result: {
          imported: false,
          error: files.length ? `No attached file named "${wanted}".` : "No file is attached — ask the user to attach the settlement report with the paperclip.",
          attached: files.map((f) => f.name),
        },
      };
    }
    const out = await callApi<{ saved: boolean; replaced: boolean; entry: SavedSettlement }>(
      ctx,
      "POST",
      "/api/accounting/amazon-settlements",
      { text: file.text, file_name: file.name },
    );
    const e = out.entry;
    return {
      result: {
        imported: true,
        saved: out.saved,
        ...(out.saved ? {} : { note: "Saving isn't switched on yet (database migration pending) — the entry was built but not stored." }),
        replaced_existing: out.replaced,
        period: e.label,
        deposit_date: e.depositDate,
        columns: Object.fromEntries(JE_COLUMNS.map((c) => [JE_COLUMN_LABELS[c], e.columns[c]])),
        total: e.total,
        amazon_reported_total: e.reportedTotal,
        ties_to_deposit: e.reconciles,
      },
      action: {
        label: "Open the journal entry",
        href: `/accounting/amazon-payments/${encodeURIComponent(e.settlementId)}`,
      },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Purchasing                                                         */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Accounting — Inventory journal                                     */
/* ------------------------------------------------------------------ */

const inventoryJournal: HelpTool = {
  page: "/accounting/inventory-journal",
  status: "Reading the inventory journal…",
  def: {
    name: "inventory_journal",
    description:
      "The monthly Inventory journal entry for QuickBooks Online since Jan 1 2026, from Fishbowl (same numbers as the Inventory Journal page). Inventory bills go to Inventory Asset, so each month: Dr Cost of Goods Sold / Cr Inventory Asset = beginning inventory + purchases (PO receipts at PO price) + added in production (finished goods made minus the parts they used — mainly Kapra fill & filling, billed to Inventory Asset but never received into Fishbowl as a part) − ending inventory (Fishbowl's nightly average-cost snapshot). A negative month flips the entry (Dr Inventory Asset / Cr COGS) — usually a big upward count adjustment. Without `month`: every month's beginning, purchases, ending, to-COGS, entry direction and units (made, used, shipped, adjusted), plus totals; the current month is marked in_progress (not final). With `month` and `item_detail: true`: that month's biggest items by to-COGS value (takes ~40 seconds — say so before calling).",
    input_schema: {
      type: "object",
      properties: {
        month: { type: "string", description: "YYYY-MM, e.g. 2026-09. Omit for all months." },
        item_detail: { type: "boolean", description: "With month: include the item-by-item breakdown (slow, ~40s)." },
      },
    },
  },
  async run(input, ctx) {
    const month = str(input.month, 7);
    type Month = {
      month: string;
      label: string;
      inProgress: boolean;
      begValue: number;
      purchases: number;
      productionAdded: number;
      madeValue: number;
      usedValue: number;
      endValue: number;
      toCogs: number;
      units: Record<string, number>;
    };
    const all = await callApi<{ months: Month[]; accounts: { cogs: string; inventory: string } }>(
      ctx,
      "GET",
      "/api/accounting/inventory-journal",
    );
    const shape = (m: Month) => ({
      month: m.month,
      label: m.label,
      in_progress: m.inProgress,
      beginning: m.begValue,
      purchases: m.purchases,
      added_in_production: m.productionAdded,
      finished_goods_made_value: m.madeValue,
      parts_used_value: m.usedValue,
      ending: m.endValue,
      to_cogs: m.toCogs,
      entry:
        m.toCogs >= 0
          ? `Dr ${all.accounts.cogs} / Cr ${all.accounts.inventory} ${Math.abs(m.toCogs).toFixed(2)}`
          : `Dr ${all.accounts.inventory} / Cr ${all.accounts.cogs} ${Math.abs(m.toCogs).toFixed(2)}`,
      units: m.units,
    });

    if (!month) {
      const finished = all.months.filter((m) => !m.inProgress);
      return {
        result: {
          months: all.months.map(shape),
          totals_finished_months: {
            purchases: Math.round(finished.reduce((s, m) => s + m.purchases, 0) * 100) / 100,
            added_in_production: Math.round(finished.reduce((s, m) => s + m.productionAdded, 0) * 100) / 100,
            to_cogs: Math.round(finished.reduce((s, m) => s + m.toCogs, 0) * 100) / 100,
          },
          inventory_now: all.months[all.months.length - 1]?.endValue ?? null,
        },
        action: { label: "Open Inventory Journal", href: "/accounting/inventory-journal" },
      };
    }

    const m = all.months.find((x) => x.month === month);
    if (!m) return { result: { error: `No month ${month}. Available: ${all.months.map((x) => x.month).join(", ")}` } };
    const out: Record<string, unknown> = { ...shape(m) };
    if (input.item_detail === true) {
      const det = await callApi<{ items: Record<string, unknown>[] }>(
        ctx,
        "GET",
        `/api/accounting/inventory-journal?month=${encodeURIComponent(month)}`,
      );
      const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
      const items = [...det.items].sort((a, b) => Math.abs(n(b.other_value_out)) - Math.abs(n(a.other_value_out)));
      out.item_count = items.length;
      out.items_sum_to_cogs = Math.round(items.reduce((s, i) => s + n(i.other_value_out), 0) * 100) / 100;
      out.top_items = items.slice(0, 25).map((i) => ({
        part: i.part,
        description: i.description,
        beginning: n(i.beg_value),
        purchases: n(i.purchased_value),
        added_in_production: n(i.production_added),
        ending: n(i.end_value),
        to_cogs: n(i.other_value_out),
        made: n(i.produced_qty),
        used: n(i.consumed_qty),
        shipped: n(i.shipped_qty),
        adjusted: n(i.adjusted_qty),
      }));
    }
    return { result: out, action: { label: `Open ${m.label}`, href: "/accounting/inventory-journal" } };
  },
};

const purchasingPlan: HelpTool = {
  page: "/inventory/purchasing",
  status: "Working out what to order…",
  def: {
    name: "purchasing_plan",
    description:
      "The Purchasing page's ingredient plan — the same numbers as the page. Without family: every product family ranked by urgency with what its order would cost (use for 'what do I need to order?', 'where do I start?'). With family (a product line like 'mini hand creme', 'lotion', 'fragrance mist', or a product name/part): that family's products to make, the order per vendor (urgency, total, lead weeks, items, and how far under a vendor's run minimum), ingredients to check in Fishbowl first, and stock to send to Kapra. Urgency 'now' means the products would run out before the ingredient could arrive and be filled at Kapra.",
    input_schema: {
      type: "object",
      properties: {
        family: { type: "string", description: "Product line, product name or part number. Omit for the overview of all families." },
        months: { type: "number", description: "Months of stock to plan for. Default 6." },
        include_all: { type: "boolean", description: "Plan for every product, not just At risk + Review ones. Default false." },
      },
    },
  },
  async run(input, ctx) {
    const qs = new URLSearchParams();
    const family = str(input.family, 120);
    if (family) qs.set("family", family);
    if (typeof input.months === "number" && input.months > 0) qs.set("months", String(Math.round(input.months)));
    if (input.include_all === true) qs.set("include", "all");
    const out = await callApi<Record<string, unknown> & { page?: string; family?: string }>(
      ctx,
      "GET",
      `/api/inventory/purchasing-plan?${qs}`,
    );
    return {
      result: out,
      action: { label: out.family ? `Open ${out.family} in Purchasing` : "Open Purchasing", href: out.page ?? "/inventory/purchasing" },
    };
  },
};

const recipeLookup: HelpTool = {
  page: "/inventory/purchasing",
  status: "Looking up the recipe…",
  def: {
    name: "recipe_lookup",
    description:
      "Look up a product's recipe (bill of materials: each ingredient, per-unit quantity, what we have, on order, vendor, how many products share it, how many we can make now and what runs out first), or one ingredient (usable stock and stock by location, open POs with due dates, vendor, current price and where it came from, lead time, its minimum/multiple/vendor run minimum, and every product it goes into). Use for 'what's in X?', 'how many X can we make?', 'what uses the white lotion bottle?', 'what does the 12oz pump cost?'.",
    input_schema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Product or ingredient name words, or a part number." },
      },
      required: ["query"],
    },
  },
  async run(input, ctx) {
    const q = str(input.query, 120);
    const out = await callApi<Record<string, unknown>>(ctx, "GET", `/api/inventory/purchasing-plan?lookup=${encodeURIComponent(q)}`);
    return { result: out };
  },
};

const setOrderingRule: HelpTool = {
  page: "/inventory/purchasing",
  status: "Saving the ordering rule…",
  changesCatalog: true,
  def: {
    name: "set_ordering_rule",
    description:
      "Save an ordering rule the Purchasing page applies (shared with everyone; same as the Ingredients & minimums drawer). For a VENDOR (exact Fishbowl vendor name, e.g. 'Kapra Cosmetics'): run_minimum (the whole order must reach this many units, e.g. Kapra's batch), each_item_minimum (every item at least this many, e.g. 500 per fragrance), lead_days. For an INGREDIENT (part number): min_order, multiple (order in packs of), price (per unit, overrides Fishbowl's last PO price), lead_days. Send null to clear a value back to Fishbowl's. Only set what the user explicitly told you; confirm what you saved.",
    input_schema: {
      type: "object",
      properties: {
        vendor: { type: "string", description: "Vendor name, for vendor rules." },
        part: { type: "string", description: "Ingredient part number, for ingredient rules (use recipe_lookup to find it)." },
        run_minimum: { type: ["number", "null"] },
        each_item_minimum: { type: ["number", "null"] },
        min_order: { type: ["number", "null"] },
        multiple: { type: ["number", "null"] },
        price: { type: ["number", "null"] },
        lead_days: { type: ["number", "null"] },
      },
    },
  },
  async run(input, ctx) {
    const vendor = str(input.vendor, 120);
    const part = str(input.part, 60);
    const has = (k: string) => Object.prototype.hasOwnProperty.call(input, k);
    let body: Record<string, unknown>;
    if (part) {
      body = { kind: "part", part };
      if (has("min_order")) body.min_qty = input.min_order;
      if (has("multiple")) body.multiple = input.multiple;
      if (has("price")) body.unit_price = input.price;
      if (has("lead_days")) body.lead_days = input.lead_days;
    } else if (vendor) {
      body = { kind: "vendor", vendor };
      if (has("run_minimum")) body.min_run_qty = input.run_minimum;
      if (has("each_item_minimum")) body.item_min_qty = input.each_item_minimum;
      if (has("lead_days")) body.lead_days = input.lead_days;
    } else {
      return { result: { saved: false, error: "Say which vendor or ingredient part the rule is for." } };
    }
    if (Object.keys(body).length <= 2) return { result: { saved: false, error: "No rule values were given." } };
    const res = await fetch(new URL("/api/inventory/purchasing-settings", ctx.origin), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: ctx.authorization },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => null)) as { setting?: unknown; error?: string } | null;
    if (!res.ok) return { result: { saved: false, error: json?.error ?? `Couldn't save (${res.status}).` } };
    return {
      result: { saved: true, setting: json?.setting },
      action: { label: "Open Purchasing", href: "/inventory/purchasing" },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Monthly marketing plan                                             */
/* ------------------------------------------------------------------ */

const planMonthParam = {
  type: "string",
  description: "The month being planned: 'next' (default), 'this', or YYYY-MM.",
} as const;

const planLink = (month: string) => `/marketing/plan?month=${month.slice(0, 7)}`;

const NOT_READY_PLAN = {
  ready: false,
  tell_the_user:
    "Monthly plans can't be saved yet: the database update for them hasn't been applied. You can still talk the plan through here, but it won't be kept. An admin needs to apply the pending database update first.",
};

const getKeyDates: HelpTool = {
  page: "/key-dates",
  status: "Checking key dates…",
  def: {
    name: "get_key_dates",
    description:
      "The company's own deadlines from the Key Dates page (trade shows, catalogs, new products, ecommerce campaigns): what each one's start-by, ready-by and actual day are, its owner, and whether it's done. Use it for 'when is the catalog due', 'what deadlines are coming up', 'what are we late on', 'who owns…'. You can't change them; an owner or admin does that on the page.",
    input_schema: {
      type: "object",
      properties: { months_ahead: { type: "number", description: "How far ahead to look, 1 to 24. Default 6." } },
    },
  },
  async run(input) {
    const months = Math.max(1, Math.min(24, Math.floor(Number(input.months_ahead) || 6)));
    const today = fmgToday();
    const items = await listKeyDates(today);
    if (!items) return { result: { ready: false, tell_the_user: "Key Dates isn't available yet: an admin needs to apply the pending database update first." } };
    const until = addDays(today, months * 31);
    return {
      result: {
        today,
        key_dates: items
          .filter((k) => k.current && (k.current.start <= until || k.current.due <= until))
          .map((k) => ({
            name: k.name,
            section: k.section,
            status: k.state,
            start_by: k.kind === "deadline" ? k.current!.start : null,
            ready_by: k.kind === "deadline" ? k.current!.due : null,
            day: k.current!.day,
            date_confirmed: !k.current!.tentative,
            owner: k.owner,
            checklist: k.checklist,
            notes: k.notes,
          })),
      },
      action: { label: "Open Key Dates", href: "/key-dates" },
    };
  },
};

const marketingPlanContext: HelpTool = {
  page: "/marketing/plan",
  status: "Reading the month ahead…",
  def: {
    name: "marketing_plan_context",
    description:
      "Do your homework before planning a month of marketing: key dates in the month and just after it, how many wholesale and D2C customers are current / at risk / churned, the best sellers in that month last year and last month, what is already scheduled (social, blog, automation emails) and which discount codes are live. Call this FIRST whenever someone asks to plan a month, a campaign calendar or 'the strategy'. Also returns the plan already saved for that month, if there is one.",
    input_schema: { type: "object", properties: { month: planMonthParam } },
  },
  async run(input) {
    const month = monthKey(str(input.month, 20));
    const [context, existing] = await Promise.all([gatherPlanContext(month), getPlan(month).catch(() => ({ ready: false, plan: null }))]);
    return {
      result: {
        ...context,
        saved_plan: existing.plan
          ? { status: existing.plan.status, goal: existing.plan.goal, items: existing.plan.items.length, note: "A plan already exists for this month — ask whether to revise it or start over before replacing it." }
          : null,
        plans_can_be_saved: existing.ready,
      },
    };
  },
};

const getMarketingPlan: HelpTool = {
  page: "/marketing/plan",
  status: "Opening the plan…",
  def: {
    name: "get_marketing_plan",
    description:
      "Read the saved marketing plan for a month: its goal, summary, approval status and every item with its id, date, status and link. Use it before changing a plan, before building its drafts, or to answer 'what's in the plan' / 'what's left to do this month'. You don't remember earlier chats, so always read the plan rather than assuming.",
    input_schema: { type: "object", properties: { month: planMonthParam } },
  },
  async run(input) {
    const month = monthKey(str(input.month, 20));
    const { ready, plan } = await getPlan(month);
    if (!ready) return { result: NOT_READY_PLAN };
    if (!plan) return { result: { month, month_label: monthLabel(month), plan: null, note: "No plan saved for this month yet." } };
    return { result: { month_label: monthLabel(month), plan }, action: { label: `Open the ${monthLabel(month)} plan`, href: planLink(month) } };
  },
};

const saveMarketingPlan: HelpTool = {
  page: "/marketing/plan",
  status: "Saving the plan…",
  def: {
    name: "save_marketing_plan",
    description:
      "Save the marketing plan for a month on the Monthly Plan page (creates it, or REPLACES its goal, summary and whole item list). It is saved as a draft for an owner or admin to approve; saving over an approved plan sends it back for approval. Nothing is created, sent or published — these are plan items, not drafts. Only call it once the user has agreed to the plan you laid out. To change a saved plan, read it with get_marketing_plan, then send the FULL revised list (keep the ids of items you are keeping, so their status and links survive).",
    input_schema: {
      type: "object",
      properties: {
        month: planMonthParam,
        goal: { type: "string", description: "The month's one goal in a sentence, e.g. 'Win back lapsed wholesale accounts before spring ordering'." },
        summary: { type: "string", description: "The strategy in 2–4 sentences: the story of the month, who it targets, how the pieces connect." },
        items: {
          type: "array",
          description: "Every plan item, in the order they happen.",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "Only when keeping an existing item — its id from get_marketing_plan." },
              kind: { type: "string", enum: [...PLAN_KINDS], description: "email = an email campaign; blog = a blog post idea; social = a social post idea; website = a change to a storefront page." },
              title: { type: "string", description: "Short name, e.g. 'Win-back: we saved your favorites' or 'Homepage banner → Mother's Day gift sets'." },
              detail: { type: "string", description: "One or two sentences: the angle, the offer, what it features, and for website items which page and which photos." },
              date: { type: "string", description: "YYYY-MM-DD it sends, publishes or goes live." },
              brand: { type: "string", enum: ["NI", "Sassy", "both"] },
              audience: { type: "string", enum: [...PLAN_AUDIENCES], description: "Email items: which customers it goes to." },
              channel: { type: "string", enum: ["wholesale", "d2c", "both"] },
              status: { type: "string", enum: [...PLAN_ITEM_STATUSES], description: "Leave out for new items (planned)." },
              link: { type: "string", description: "Only when keeping an item that already has a draft — its existing link." },
            },
            required: ["kind", "title", "detail"],
          },
        },
      },
      required: ["items"],
    },
  },
  async run(input, ctx) {
    const month = monthKey(str(input.month, 20));
    const saved = await savePlan({ month, goal: str(input.goal, 300), summary: str(input.summary, 1500), items: input.items, userId: ctx.userId });
    if (!saved.ready || !saved.plan) return { result: NOT_READY_PLAN };
    const by = (k: PlanKind) => saved.plan!.items.filter((i) => i.kind === k).length;
    return {
      result: {
        saved: true,
        month_label: monthLabel(month),
        status: saved.plan.status,
        items: { email: by("email"), blog: by("blog"), social: by("social"), website: by("website") },
        ...(saved.reopened ? { tell_the_user: "This plan had been approved; changing it sent it back to draft, so it needs approving again." } : {}),
        note: "Saved as a draft plan. An owner or admin approves it on the Monthly Plan page or the dashboard. Nothing has been built yet.",
      },
      action: { label: `Open the ${monthLabel(month)} plan`, href: planLink(month) },
    };
  },
};

const updatePlanItems: HelpTool = {
  page: "/marketing/plan",
  status: "Updating the plan…",
  def: {
    name: "update_plan_items",
    description:
      "Change single items of a saved marketing plan without resaving the whole thing: mark one drafted after you build its draft (status 'drafted' + link to the draft), tick it done, skip it, move its date, reword it, or remove it. Use right after studio / create_email_template / create_email_sequence / create_blog_post / create_social_post when the draft was for a plan item. Does not affect the plan's approval.",
    input_schema: {
      type: "object",
      properties: {
        month: planMonthParam,
        items: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "The item's id from get_marketing_plan." },
              status: { type: "string", enum: [...PLAN_ITEM_STATUSES] },
              link: { type: "string", description: "In-app link to the draft built for it, exactly as the create tool returned it (e.g. /templates?edit=…, /templates?folder=…)." },
              title: { type: "string" },
              detail: { type: "string" },
              date: { type: "string", description: "YYYY-MM-DD" },
              remove: { type: "boolean" },
            },
            required: ["id"],
          },
        },
      },
      required: ["items"],
    },
  },
  async run(input) {
    const month = monthKey(str(input.month, 20));
    const changes = (Array.isArray(input.items) ? input.items : [])
      .map((c) => (c && typeof c === "object" ? (c as Record<string, unknown>) : {}))
      .filter((c) => typeof c.id === "string")
      .map((c) => ({
        id: c.id as string,
        ...(c.status !== undefined ? { status: c.status } : {}),
        ...(c.link !== undefined ? { link: c.link } : {}),
        ...(c.title !== undefined ? { title: c.title } : {}),
        ...(c.detail !== undefined ? { detail: c.detail } : {}),
        ...(c.date !== undefined ? { date: c.date } : {}),
        ...(c.remove === true ? { remove: true } : {}),
      }));
    const res = await patchItems(month, changes);
    if (!res.ready) return { result: NOT_READY_PLAN };
    if (!res.plan) return { result: { updated: 0, note: "No plan saved for that month." } };
    const left = res.plan.items.filter((i) => i.status === "planned").length;
    return {
      result: { updated: res.changed, still_planned: left, of: res.plan.items.length },
      action: { label: `Open the ${monthLabel(month)} plan`, href: planLink(month) },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Changes to things that already exist (confirmed in chat first)     */
/* ------------------------------------------------------------------ */

const COPY_FIELD_NAMES = ["shortDescription", "longDescription", "benefits", "ingredients", "howToUse"] as const;
const COPY_FIELD_LABELS: Record<(typeof COPY_FIELD_NAMES)[number], string> = {
  shortDescription: "Short description",
  longDescription: "Long description",
  benefits: "Benefits",
  ingredients: "Ingredients",
  howToUse: "How to use",
};

/** The part number in a /products/<part> path, when the user is on a product page. */
const partFromPath = (pathname?: string) => {
  const m = /^\/products\/([^/?#]+)/.exec(pathname ?? "");
  return m ? decodeURIComponent(m[1]) : "";
};

const getProductCopy: HelpTool = {
  page: "/products",
  status: "Reading the product's copy…",
  def: {
    name: "get_product_copy",
    description:
      "Read a product's storefront copy — the text shoppers see on its page (short description, long description, benefits, ingredients, how to use) — and its fragrance notes (top, mid, dry). Pass the part number; when the user is on a product page (/products/<part>) and says \"this product\", omit it. Look the part up with query_data (dataset products) when they give a name. Always read the current copy before proposing a change to it.",
    input_schema: { type: "object", properties: { part: { type: "string", description: "Fishbowl part number, e.g. NI-HC-LAV-4" } } },
  },
  async run(input, ctx) {
    const part = str(input.part, 80) || partFromPath(ctx.pathname);
    if (!part) return { result: { error: "Which product? Ask for its name or part number, then look the part up." } };
    const out = await callApi<{ part: string; name: string; found: boolean; copy: Record<string, string>; notes: Record<string, string> }>(
      ctx,
      "GET",
      `/api/products/copy?part=${encodeURIComponent(part)}`,
    );
    if (!out.found) return { result: { error: `No product with part number ${part}. Look it up with query_data (dataset products).` } };
    return {
      result: { part: out.part, name: out.name, copy: out.copy, fragrance_notes: out.notes, can_change: canEditCatalog(ctx.role) },
      action: { label: `Open ${out.name}`, href: `/products/${encodeURIComponent(out.part)}` },
    };
  },
};

const updateProductCopy: HelpTool = {
  page: "/products",
  status: "Saving the product's copy…",
  changesCatalog: true,
  def: {
    name: "update_product_copy",
    description:
      "Change one or more of a product's storefront copy fields — the same text the product page's Details tab edits. This is LIVE: the stores show the new text within about a minute. So: read the current copy with get_product_copy, show the user the exact new text for each field you'd change, and call this ONLY after they have said yes to that text. Send only the fields that change. Plain text, or simple formatting with <p>, <strong>, <em>, <ul>, <li>. You cannot change a product's name, price, photos or stock here.",
    input_schema: {
      type: "object",
      properties: {
        part: { type: "string", description: "Fishbowl part number." },
        changes: {
          type: "object",
          description: "field → the full new text for that field (it replaces what's there).",
          properties: Object.fromEntries(COPY_FIELD_NAMES.map((f) => [f, { type: "string", description: COPY_FIELD_LABELS[f] }])),
        },
      },
      required: ["part", "changes"],
    },
  },
  async run(input, ctx) {
    const part = str(input.part, 80) || partFromPath(ctx.pathname);
    if (!part) return { result: { saved: false, error: "Which product? A part number is needed." } };
    const changes = (input.changes && typeof input.changes === "object" ? input.changes : {}) as Record<string, unknown>;
    const fields = COPY_FIELD_NAMES.filter((f) => typeof changes[f] === "string");
    if (!fields.length) return { result: { saved: false, error: "Nothing to change — say which field and the new text." } };

    // The product must exist: the copy table would happily save text for a typo'd part.
    const { data: product } = await supabaseServer.from("inventory_products").select("part, display_name").eq("part", part).maybeSingle();
    const found = product as { part: string; display_name: string | null } | null;
    if (!found) return { result: { saved: false, error: `No product with part number ${part}. Look it up with query_data first.` } };

    const saved: string[] = [];
    const failed: string[] = [];
    for (const field of fields) {
      try {
        await callApi(ctx, "PATCH", "/api/products/copy", { part, field, value: String(changes[field]).slice(0, 20000) });
        saved.push(COPY_FIELD_LABELS[field]);
      } catch (e) {
        failed.push(`${COPY_FIELD_LABELS[field]}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return {
      result: {
        saved: saved.length > 0,
        product: found.display_name || part,
        fields_saved: saved,
        ...(failed.length ? { fields_failed: failed } : {}),
        tell_the_user: "The stores pick up the new text within about a minute.",
      },
      action: { label: `Open ${found.display_name || part}`, href: `/products/${encodeURIComponent(part)}` },
    };
  },
};

const setFragranceNotes: HelpTool = {
  page: "/products",
  status: "Saving the fragrance notes…",
  changesCatalog: true,
  def: {
    name: "set_fragrance_notes",
    description:
      "Set a product's fragrance notes (Top, Mid, Dry on the product page's Details tab) — either by copying them from another product (copy_from_part) or from text you pass (notes). It replaces all three notes and is LIVE on the stores within about a minute. So first read both products with get_product_copy, show the user the notes that would be saved, and if the product already has notes show those too and say they will be replaced. Call this ONLY after the user has said yes.",
    input_schema: {
      type: "object",
      properties: {
        part: { type: "string", description: "Part number of the product to change. Omit when the user is on its product page and says \"this product\"." },
        copy_from_part: { type: "string", description: "Part number of the product whose notes to copy." },
        notes: {
          type: "object",
          description: "The notes to save, when not copying from another product.",
          properties: { top: { type: "string" }, mid: { type: "string" }, dry: { type: "string" } },
        },
      },
    },
  },
  async run(input, ctx) {
    const part = str(input.part, 80) || partFromPath(ctx.pathname);
    if (!part) return { result: { saved: false, error: "Which product? A part number is needed." } };
    const from = str(input.copy_from_part, 80);
    let notes = (input.notes && typeof input.notes === "object" ? input.notes : null) as Record<string, unknown> | null;
    if (from) {
      if (from === part) return { result: { saved: false, error: "The two part numbers are the same." } };
      const src = await callApi<{ found: boolean; name: string; notes: Record<string, string> }>(
        ctx,
        "GET",
        `/api/products/copy?part=${encodeURIComponent(from)}`,
      );
      if (!src.found) return { result: { saved: false, error: `No product with part number ${from}.` } };
      if (!Object.keys(src.notes).length) return { result: { saved: false, error: `${src.name} (${from}) has no fragrance notes to copy.` } };
      notes = src.notes;
    }
    if (!notes) return { result: { saved: false, error: "Nothing to save — give the notes, or the part number to copy them from." } };
    const out = await callApi<{ notes: Record<string, string> }>(ctx, "PATCH", "/api/products/copy", { part, notes });
    return {
      result: { saved: true, part, notes_saved: out.notes, tell_the_user: "The stores pick up the notes within about a minute. If the product page is open, reload it to see them." },
      action: { label: `Open ${part}`, href: `/products/${encodeURIComponent(part)}` },
    };
  },
};

const checkEmailConnection: HelpTool = {
  page: "*",
  status: "Checking your Outlook connection…",
  def: {
    name: "check_email_connection",
    description:
      "Check whether the person's own Outlook connection really works for sending email from the portal, and what happened to their most recent sends. It runs the same Microsoft check a real send does, so it is the truth even when Settings says Connected. Use it whenever someone says they can't send an email, that Outlook is or isn't connected, or that an email didn't go out. It only covers the person asking.",
    input_schema: { type: "object", properties: {} },
  },
  async run(_input, ctx) {
    const { data: row } = await supabaseServer
      .from("user_email_accounts")
      .select("email, status, connected_at")
      .eq("user_id", ctx.userId)
      .maybeSingle();
    const account = row as { email: string; status: string; connected_at: string | null } | null;

    let works = false;
    let problem: string | null = null;
    if (!account || account.status === "disconnected") {
      problem = "No Outlook is connected. Open Settings → Email connection and click Connect Outlook.";
    } else {
      try {
        await getAccessTokenForUser(ctx.userId);
        works = true;
      } catch (e) {
        problem = e instanceof Error ? e.message : String(e);
      }
    }

    // Their last few sends (Email reps / Email customers): a send can start fine and still fail per person.
    const { data: jobs } = await supabaseServer
      .from("email_send_jobs")
      .select("created_at, subject_template, status, target_count, sent_count, failed_count, error_summary")
      .eq("created_by", ctx.userId)
      .order("created_at", { ascending: false })
      .limit(3);

    return {
      result: {
        outlook_address: account?.email ?? null,
        connected_since: account?.connected_at ?? null,
        can_send_now: works,
        ...(problem ? { problem } : {}),
        recent_sends: ((jobs ?? []) as Record<string, unknown>[]).map((j) => ({
          when: j.created_at,
          subject: j.subject_template,
          status: j.status,
          recipients: j.target_count,
          sent: j.sent_count,
          failed: j.failed_count,
          ...(j.error_summary ? { failures: String(j.error_summary).slice(0, 1500) } : {}),
        })),
        tell_the_user: works
          ? "The connection works. If Send was greyed out, the pop-up says why under the message box (no subject, no message, or the chosen reps have no email address)."
          : "Give them the problem and the fix in plain words.",
      },
      action: { label: "Open Email connection", href: "/settings?section=email-connection" },
    };
  },
};

const updateDiscountCode: HelpTool = {
  page: "/storefronts/discounts",
  status: "Updating the discount code…",
  changesCatalog: true,
  def: {
    name: "update_discount_code",
    description:
      "Change an existing discount code: pause it, turn it back on, move its start or end date, or change its internal note. Takes effect at checkout straight away, so say back exactly what will change (\"Pause HOLIDAY26 on Sassy?\") and call this ONLY after the user says yes. Find the code first with query_data (dataset discounts) if you're not sure it exists. You cannot change what a code gives, its products or its limits, and you cannot delete one — those are the pencil and trash icons on the Discounts page.",
    input_schema: {
      type: "object",
      properties: {
        code: { type: "string", description: "The code as shoppers type it, e.g. HOLIDAY26." },
        active: { type: "boolean", description: "false = pause it, true = turn it back on." },
        starts: { type: "string", description: "YYYY-MM-DD (start of that day, Central), or \"none\" to clear." },
        ends: { type: "string", description: "YYYY-MM-DD (end of that day, Central), or \"none\" for no end date." },
        note: { type: "string", description: "New internal note." },
      },
      required: ["code"],
    },
  },
  async run(input, ctx) {
    const fail = (error: string) => ({ result: { updated: false, error } });
    const code = str(input.code, 60).toUpperCase().replace(/\s+/g, "");
    if (!code) return fail("Which code? Ask for it.");
    const { data, error } = await supabaseServer.from("storefront_discounts").select("id, code, brand, active, starts_at, ends_at").eq("code", code);
    if (error) return fail(error.message);
    const rows = (data ?? []) as { id: string; code: string; brand: string; active: boolean; starts_at: string | null; ends_at: string | null }[];
    if (!rows.length) return fail(`There's no code ${code}. Check the spelling against the Discounts page.`);
    if (rows.length > 1) return fail(`More than one code is named ${code} (${rows.map((r) => r.brand).join(", ")}). That one needs changing on the Discounts page.`);
    const row = rows[0];

    const patch: Record<string, unknown> = { id: row.id };
    if (typeof input.active === "boolean") patch.active = input.active;
    for (const [key, col, end] of [["starts", "starts_at", false], ["ends", "ends_at", true]] as const) {
      const v = str(input[key], 10).toLowerCase();
      if (!v) continue;
      if (v === "none") patch[col] = null;
      else {
        const iso = centralDayIso(v, end);
        if (!iso) return fail("Dates must be YYYY-MM-DD.");
        patch[col] = iso;
      }
    }
    if (typeof input.note === "string") patch.note = str(input.note, 300);
    if (Object.keys(patch).length === 1) return fail("Nothing to change — say whether to pause it, turn it on, or which date to move.");
    const startsAt = (patch.starts_at ?? row.starts_at) as string | null;
    const endsAt = (patch.ends_at ?? row.ends_at) as string | null;
    if (startsAt && endsAt && endsAt < startsAt) return fail("The end date can't be before the start date.");

    const { discount } = await callApi<{ discount: { code: string; brand: string; active: boolean; starts_at: string | null; ends_at: string | null; note: string | null } }>(
      ctx,
      "PATCH",
      "/api/storefront-discounts",
      patch,
    );
    return {
      result: { updated: true, code: discount.code, store: discount.brand, active: discount.active, starts_at: discount.starts_at, ends_at: discount.ends_at, note: discount.note },
      action: { label: `Open ${discount.code} in Discounts`, href: `/storefronts/discounts?v=${Date.now().toString(36)}` },
    };
  },
};

const updateSalesRep: HelpTool = {
  page: "/sales-team",
  status: "Updating the rep…",
  def: {
    name: "update_sales_rep",
    description:
      "Change a sales rep's details in the Rep Directory: mailing address (street, city, state, zip), email, phone, territory, agency or samples tier. Only the fields you pass change. To LOOK UP a rep's address or contact details use query_data (dataset sales_reps) instead. Before calling, say back exactly what will change (\"Change Tana Erickson's address to 123 Main St, Chanhassen, MN 55317?\") and call this ONLY after the user says yes. When they give an address in one line, split it into street, city, state (2 letters) and zip yourself. You cannot add or delete a rep; that's Add rep on the Rep Directory and Delete rep on the rep's page.",
    input_schema: {
      type: "object",
      properties: {
        rep: { type: "string", description: "The rep's name as in the directory, e.g. \"Tana Erickson\". Part of the name is fine if it's unique." },
        agency_hint: { type: "string", description: "Agency name, only to tell apart two reps with the same name." },
        address: { type: "string", description: "Street line, e.g. \"8941 Audubon Rd\" (include suite or unit)." },
        city: { type: "string" },
        state: { type: "string", description: "Two-letter state, e.g. MN." },
        zip: { type: "string" },
        email: { type: "string" },
        phone: { type: "string" },
        territory: { type: "string" },
        agency: { type: "string" },
        samples: { type: "string", description: "Samples tier, e.g. A or B." },
      },
      required: ["rep"],
    },
  },
  async run(input, ctx) {
    const fail = (error: string) => ({ result: { updated: false, error } });
    const name = str(input.rep, 120);
    if (!name) return fail("Which rep? Ask for the name.");
    const { data, error } = await supabaseServer
      .from("sales_reps")
      .select("id, name, agency")
      .ilike("name", `%${name.replace(/[%_,()]/g, " ").trim().replace(/\s+/g, "%")}%`)
      .order("name")
      .limit(10);
    if (error) return fail(error.message);
    let rows = (data ?? []) as { id: string; name: string; agency: string }[];
    const exact = rows.filter((r) => r.name.toLowerCase() === name.toLowerCase());
    if (exact.length) rows = exact;
    const hint = str(input.agency_hint, 80).toLowerCase();
    if (rows.length > 1 && hint) {
      const narrowed = rows.filter((r) => (r.agency ?? "").toLowerCase().includes(hint));
      if (narrowed.length) rows = narrowed;
    }
    if (!rows.length) return fail(`No rep named "${name}" in the Rep Directory. Check the spelling, or look them up with query_data (sales_reps).`);
    if (rows.length > 1)
      return fail(`More than one rep matches "${name}": ${rows.map((r) => `${r.name} (${r.agency || "no agency"})`).join("; ")}. Ask which one.`);

    const patch: Record<string, string> = {};
    for (const key of ["address", "city", "state", "zip", "email", "phone", "territory", "agency", "samples"] as const) {
      if (typeof input[key] === "string") patch[key] = str(input[key], 200);
    }
    if (patch.state) patch.state = patch.state.toUpperCase();
    if (!Object.keys(patch).length) return fail("Nothing to change. Ask what should be different.");

    const { rep } = await callApi<{ rep: Record<string, unknown> }>(ctx, "PATCH", `/api/sales-reps/${rows[0].id}`, patch);
    return {
      result: { updated: true, changed: Object.keys(patch), rep },
      action: { label: `Open ${rows[0].name}`, href: `/sales-team/${rows[0].id}` },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Mass import from a file                                            */
/* ------------------------------------------------------------------ */

const MAX_IMPORT_ROWS = 2000;

/** The attached file by name; the only one, when there is just one. */
function attachedFile(ctx: ToolContext, wanted: string) {
  const files = ctx.attachments ?? [];
  return files.find((f) => f.name === wanted) ?? files.find((f) => f.name.toLowerCase().includes(wanted.toLowerCase()) && wanted) ?? (files.length === 1 ? files[0] : undefined);
}

const noFile = (ctx: ToolContext, wanted: string) => ({
  result: {
    error: (ctx.attachments ?? []).length
      ? `No attached file named "${wanted}".`
      : "No file is attached. Ask the user to attach the spreadsheet, photo or PDF with the paperclip.",
    attached: (ctx.attachments ?? []).map((f) => f.name),
  },
});

const previewImportFile: HelpTool = {
  page: "*",
  status: "Reading the file…",
  def: {
    name: "preview_import_file",
    description:
      "Look inside an attached file before importing it: its column headings, how many lines, the first few lines, and for each kind of import (reps, products, new products, storefront accounts, key dates) which columns were recognised and which fields exist. Call this first whenever the user attaches a file and wants its contents put into the app (\"update the reps from this\", \"here are the new weights\", \"import this\"). Changes nothing.",
    input_schema: {
      type: "object",
      properties: { file_name: { type: "string", description: "Name of the attached file, exactly as listed in the chat." } },
      required: ["file_name"],
    },
  },
  async run(input, ctx) {
    const wanted = str(input.file_name, 200);
    const file = attachedFile(ctx, wanted);
    if (!file) return noFile(ctx, wanted);
    const table = parseTable(file.text);
    if (!table.columns.length) return { result: { error: "That file has no table in it that I can read." } };
    const kinds = IMPORT_KINDS.map((k) => adapterFor(k)!).map((a) => {
      const { mapping, unmapped } = autoMap(table.columns, a.fields);
      return {
        kind: a.kind,
        what_it_is: a.about,
        you_may_import_this: a.canUse(ctx.role),
        columns_recognised: Object.fromEntries(Object.entries(mapping).map(([c, f]) => [c, f === COL_ID ? "(our record id)" : f === COL_APPLY ? "(apply yes/no)" : f])),
        columns_not_recognised: unmapped,
        fields: a.fields
          .filter((f) => f.aliases.length || f.matchOnly)
          .map((f) => ({ key: f.key, label: f.label, ...(f.options ? { allowed: f.options } : {}), ...(f.matchOnly ? { used_only_to_find_the_record: true } : {}) })),
        records_are_found_by: a.matchBy,
        can_add_new: !!a.createNeeds,
      };
    });
    return {
      result: {
        file: file.name,
        read_from_a_photo_or_pdf: READ_FROM.test(file.name),
        columns: table.columns,
        lines: table.rows.length,
        first_lines: table.rows.slice(0, 5).map((r) => Object.fromEntries(table.columns.map((c, i) => [c, r[i]]).filter(([, v]) => v !== ""))),
        kinds,
        not_importable: "Stock counts and costs can't be imported (they come from Fishbowl and Point B). Prices only go in with a NEW product (new_products); an existing product's prices are changed on its page. Fishbowl customers can't be changed from the portal either.",
      },
    };
  },
};

/** Work out what a table would change, save it as a proposal and hand back its card. Changes nothing. */
async function propose(
  ctx: ToolContext,
  adapter: ImportAdapter,
  from: { table: ParsedTable; mapping: Record<string, string>; decisions?: Decision[]; fileName: string; unmapped: string[]; replace?: boolean },
): Promise<ToolResult> {
  const { table, mapping, decisions, unmapped } = from;
  const existing = await adapter.load();
  const { rows, counts } = planImport({
    table,
    mapping,
    fields: adapter.fields,
    existing,
    matchBy: adapter.matchBy,
    createNeeds: adapter.createNeeds,
    createRequires: adapter.createRequires,
    implied: adapter.implied,
    refine: adapter.refiner?.(existing, { replace: from.replace }),
    exactOnly: adapter.exactOnly,
    decisions,
    noun: adapter.noun,
  });
  const fromImage = READ_FROM.test(from.fileName);
  const batch = await saveProposal({ userId: ctx.userId, kind: adapter.kind, fileName: from.fileName.replace(READ_FROM, ""), fromImage, mapping, rows });
  const label = (key: string) => adapter.fields.find((f) => f.key === key)?.label ?? key;
  const clip = (s: string) => (s.length > 80 ? s.slice(0, 80) + "…" : s);
  const nothing = counts.change + counts.create === 0;
  return {
    result: {
      proposed: true,
      nothing_changes_until_the_user_clicks_apply: true,
      summary: describeCounts(counts, adapter.noun),
      counts: {
        will_change: counts.change,
        will_be_added_as_new: counts.create,
        already_the_same: counts.same,
        need_the_users_decision: counts.unsure,
        not_matched: counts.unmatched,
        skipped: counts.skip,
      },
      columns_read_as: Object.fromEntries(Object.entries(mapping).filter(([, f]) => f !== COL_ID && f !== COL_APPLY).map(([c, f]) => [c, label(f)])),
      columns_left_out: unmapped.filter((c) => !(c in mapping)),
      examples: rows
        .filter((r) => r.status === "change")
        .slice(0, 8)
        .map((r) => `${r.label}: ${Object.entries(r.changes).map(([k, c]) => `${label(k)} "${clip(c.from) || "(blank)"}" → "${clip(c.to)}"`).join("; ")}`),
      new_records: rows.filter((r) => r.status === "create").slice(0, 15).map((r) => ({ row: r.row, name: r.label, values: Object.fromEntries(Object.entries(r.values ?? {}).slice(0, 14).map(([k, v]) => [label(k), clip(v)])) })),
      need_decision: rows
        .filter((r) => r.status === "unsure")
        .slice(0, 25)
        .map((r) => ({ row: r.row, in_file: r.label, could_be: r.candidates?.map((c) => ({ record_id: c.id, name: c.label, detail: c.sub })), can_be_added_as_new: !!adapter.createNeeds })),
      not_matched: rows.filter((r) => r.status === "unmatched").slice(0, 25).map((r) => ({ row: r.row, in_file: r.label, why: r.notes.join(" ") })),
      lines_with_notes: rows.filter((r) => r.notes.length && r.status !== "unsure" && r.status !== "unmatched").slice(0, 25).map((r) => ({ row: r.row, name: r.label, notes: r.notes })),
      ...(fromImage ? { read_from_a_photo_or_pdf: "Reading a picture is less sure than a spreadsheet. Tell the user to check the review file line by line before applying." } : {}),
      tell_the_user: nothing
        ? "Nothing would change. Say why (everything already matches, or nothing matched) and what they can do."
        : "A card is showing with Download review file, Apply and Cancel. Say the counts in one or two sentences, list the lines that need their decision (ask about each), and tell them nothing changes until they click Apply, and that they can Undo after.",
    },
    action: { label: `Import: ${describeCounts(counts, adapter.noun)}`, import: cardFor(batch, adapter) },
  };
}

const proposeImport: HelpTool = {
  page: "*",
  status: "Matching the file to your records…",
  def: {
    name: "propose_import",
    description:
      "Prepare a mass import from an attached file: match every line to an existing record, work out exactly what would change, save that as a proposal and show the user a card with a review spreadsheet, an Apply button and a Cancel button. THIS CHANGES NOTHING: only the user clicking Apply on the card makes the changes, and they can Undo afterwards. Call preview_import_file first. Pass column_map for any column the preview did not recognise but you can tell what it is (or \"ignore\" to leave a column out); recognised columns need not be repeated. When the user settles an unsure line (\"line 12 is Jill Rowley\", \"line 7 is new\", \"skip line 3\"), call this again with the same file and all decisions so far: each call makes a fresh proposal that replaces the last card. Blank cells never erase what's on file.",
    input_schema: {
      type: "object",
      properties: {
        file_name: { type: "string", description: "Name of the attached file, exactly as listed in the chat." },
        kind: { type: "string", enum: IMPORT_KINDS, description: "What the file holds. new_products = part numbers to add, or a Copy from column; products = changes to products that exist." },
        replace_existing: { type: "boolean", description: "new_products only: let a copy overwrite details already filled in on a product that exists. Only when the user asked for that." },
        column_map: {
          type: "object",
          description: "File column heading → field key from the preview (e.g. {\"Addr\": \"address\", \"Internal notes\": \"ignore\"}).",
          additionalProperties: { type: "string" },
        },
        decisions: {
          type: "array",
          description: "The user's answers for lines that weren't matched for certain.",
          items: {
            type: "object",
            properties: {
              row: { type: "number", description: "Line number as reported." },
              record_id: { type: "string", description: "The existing record this line is for (from the candidates)." },
              action: { type: "string", enum: ["new", "skip"], description: "new = add it as a new record; skip = leave this line out." },
            },
            required: ["row"],
          },
        },
      },
      required: ["file_name", "kind"],
    },
  },
  async run(input, ctx) {
    const fail = (error: string) => ({ result: { proposed: false, error } });
    const adapter = adapterFor(input.kind);
    if (!adapter) return fail(`I can import ${IMPORT_KINDS.join(" or ")}. Other kinds aren't set up yet.`);
    if (!adapter.canUse(ctx.role)) return fail(adapter.denied);
    const wanted = str(input.file_name, 200);
    const file = attachedFile(ctx, wanted);
    if (!file) return { result: { proposed: false, ...noFile(ctx, wanted).result } };

    const table = parseTable(file.text);
    if (!table.rows.length) return fail("That file has no lines under its headings.");
    if (table.rows.length > MAX_IMPORT_ROWS) return fail(`That file has ${table.rows.length.toLocaleString()} lines; an import takes up to ${MAX_IMPORT_ROWS.toLocaleString()}. Split it into smaller files.`);

    const { mapping, unmapped } = autoMap(table.columns, adapter.fields);
    const fieldKeys = new Set(adapter.fields.map((f) => f.key));
    const bad: string[] = [];
    for (const [col, target] of Object.entries((input.column_map && typeof input.column_map === "object" ? input.column_map : {}) as Record<string, unknown>)) {
      const column = table.columns.find((c) => c === col) ?? table.columns.find((c) => c.toLowerCase() === col.toLowerCase());
      if (!column) {
        bad.push(`no column "${col}"`);
        continue;
      }
      if (target === "ignore") delete mapping[column];
      else if (typeof target === "string" && fieldKeys.has(target)) {
        for (const [c, t] of Object.entries(mapping)) if (t === target) delete mapping[c];
        mapping[column] = target;
      } else bad.push(`"${String(target)}" is not a field`);
    }
    if (bad.length) return fail(`column_map problem: ${bad.join("; ")}. Fields: ${[...fieldKeys].join(", ")}.`);
    const mappedFields = new Set(Object.values(mapping));
    if (!adapter.matchBy.some((k) => mappedFields.has(k)) && !mappedFields.has(COL_ID)) {
      return fail(`I can't tell which column says which ${adapter.noun} each line is for. It needs one of: ${adapter.matchBy.map((k) => adapter.fields.find((f) => f.key === k)?.label).join(", ")}. Ask the user which column that is.`);
    }

    const decisions = (Array.isArray(input.decisions) ? input.decisions : [])
      .map((d) => d as Record<string, unknown>)
      .filter((d) => d && Number.isFinite(Number(d.row)))
      .map((d): Decision => ({ row: Number(d.row), record_id: str(d.record_id, 120) || undefined, action: d.action === "new" || d.action === "skip" ? d.action : undefined }));

    return propose(ctx, adapter, { table, mapping, decisions, fileName: file.name, unmapped, replace: input.replace_existing === true });
  },
};

const proposeProducts: HelpTool = {
  page: "/products",
  status: "Checking the part numbers…",
  changesCatalog: true,
  def: {
    name: "propose_products",
    description:
      "Add products, or copy details from one product to another, from what the user typed in chat (for an attached file use propose_import with kind new_products). One line per product, up to 200: part is the product to add or fill in, copy_from the product to copy. Send ALL of them in one call, including ones that may not exist yet: a part number that doesn't exist is created, unpublished; one that exists has its blanks filled; a line that can't be done is named with the reason and the rest go ahead. Don't look the products up first. The UPC is never copied: pass each one's own if the user gave it. Other details go in set, and win over the copy. THIS CHANGES NOTHING: it shows a card and only the user's click on Apply saves.",
    input_schema: {
      type: "object",
      properties: {
        products: {
          type: "array",
          items: {
            type: "object",
            properties: {
              part: { type: "string", description: "The part number to add or fill in, e.g. 102-00-02." },
              copy_from: { type: "string", description: "The product to copy, e.g. 100-00-02." },
              upc: { type: "string", description: "This product's own 12-digit UPC." },
              set: {
                type: "object",
                description: `Details to set, field → value. Fields: ${NEW_PRODUCT_FIELDS.filter((f) => !f.control && f.key !== "part" && f.key !== "barcode").map((f) => f.key).join(", ")}. A new product without copy_from needs brand (NI or Sassy) and product_form, and product_name for Sassy.`,
                additionalProperties: { type: "string" },
              },
            },
            required: ["part"],
          },
        },
        copy_photos: { type: "boolean", description: "Bring the copied product's own photos onto NEW products. Only if the user asked: new codes often mean new packaging." },
        replace_existing: { type: "boolean", description: "Let the copy overwrite details already filled in. Only if the user asked to replace." },
      },
      required: ["products"],
    },
  },
  async run(input, ctx) {
    const fail = (error: string) => ({ result: { proposed: false, error } });
    const adapter = adapterFor("new_products")!;
    if (!adapter.canUse(ctx.role)) return fail(adapter.denied);
    const lines = (Array.isArray(input.products) ? input.products : []).filter((p): p is Record<string, unknown> => !!p && typeof p === "object");
    if (!lines.length) return fail("Which products? Ask for the new part numbers, and the product each one copies.");
    if (lines.length > 200) return fail("That's more than 200 products. Offer the Excel template instead (new_product_template).");

    const fields = new Map(adapter.fields.map((f) => [f.key, f]));
    const unknown = new Set<string>();
    const filled = lines.map((p) => {
      const set = (p.set && typeof p.set === "object" ? p.set : {}) as Record<string, unknown>;
      const row: Record<string, string> = {};
      for (const [k, v] of Object.entries(set)) {
        if (!fields.has(k) || fields.get(k)!.control || k === "part") unknown.add(k);
        else if (v !== null && v !== undefined) row[k] = String(v);
      }
      row.part = str(p.part, 80);
      if (str(p.copy_from, 80)) row.copy_from = str(p.copy_from, 80);
      if (str(p.upc, 40)) row.barcode = str(p.upc, 40);
      if (input.copy_photos === true && row.copy_from) row.copy_photos = "yes";
      return row;
    });
    if (unknown.size) return fail(`Not a field I can set: ${[...unknown].join(", ")}. Fields: ${[...fields.keys()].join(", ")}.`);
    const used = adapter.fields.filter((f) => filled.some((row) => row[f.key]));
    return propose(ctx, adapter, {
      table: { columns: used.map((f) => f.label), rows: filled.map((row) => used.map((f) => row[f.key] ?? "")) },
      mapping: Object.fromEntries(used.map((f) => [f.label, f.key])),
      fileName: "your message",
      unmapped: [],
      replace: input.replace_existing === true,
    });
  },
};

const newProductTemplate: HelpTool = {
  page: "/products",
  status: "Getting the template…",
  changesCatalog: true,
  def: {
    name: "new_product_template",
    description:
      "Give the user the blank Excel template for adding products: one row per product, with drop-downs and a Copy from column. Use when they want to add several products and haven't given the details. They fill it in and attach it back here; then propose_import with kind new_products.",
    input_schema: { type: "object", properties: {} },
  },
  async run() {
    return {
      result: {
        ready: true,
        tell_the_user:
          "The download button is showing. One row per product: only the part number is always needed, plus either Copy from, or brand and form. Attach the filled file here; they'll see a card to check before anything is saved. New products start unpublished.",
      },
      action: { label: "Download the new product template", file: { url: "/api/products/template", filename: "new-products-template.xlsx" } },
    };
  },
};

const productDetailsSheet: HelpTool = {
  page: "/products",
  status: "Making the product sheet…",
  def: {
    name: "product_details_sheet",
    description:
      "Give the user an Excel file with EVERY detail of the products they name: names, fragrance, size, prices, case pack, UPC, weight, notes, and all the shop text (short and long description, benefits, ingredients, how to use, retailer notes), one row per product on one tab. Use this, never export_report, whenever they want product details, product copy or a sheet to edit products in. They can edit the text and attach it back (propose_import, kind products).",
    input_schema: {
      type: "object",
      properties: {
        prefixes: { type: "array", items: { type: "string" }, description: "Starts of part numbers, for whole lines: [\"100-00\", \"102-00\"]." },
        parts: { type: "array", items: { type: "string" }, description: "Exact part numbers." },
      },
    },
  },
  async run(input) {
    const list = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => str(x, 80)).filter(Boolean);
    const want = { prefixes: list(input.prefixes), parts: list(input.parts) };
    if (!want.prefixes.length && !want.parts.length) return { result: { error: "Which products? Ask for part numbers or the start of them, like 100-00." } };
    if (want.parts.length > 200) return { result: { error: "That's a lot of part numbers for one request. Use prefixes, or have them select the products on the Products page and click Download details." } };
    const rows = await productRows(want);
    if (!rows.length) return { result: { error: "No products match those part numbers. Look them up with query_data (dataset products)." } };
    const query = new URLSearchParams({ ...(want.prefixes.length ? { prefixes: want.prefixes.join(",") } : {}), ...(want.parts.length ? { parts: want.parts.join(",") } : {}) });
    const name = [...want.prefixes, ...want.parts].slice(0, 3).join(" ").replace(/[^A-Za-z0-9 _-]+/g, "");
    return {
      result: {
        ready: true,
        products: rows.length,
        by_prefix: Object.fromEntries(want.prefixes.map((p) => [p, rows.filter((r) => r.part.toUpperCase().startsWith(p.toUpperCase())).length])),
        without_a_long_description: rows.filter((r) => !r.long_description).map((r) => r.part),
        tell_the_user:
          "The download button is showing: every detail, shop text included. They can edit the text, UPC, weight and the like and attach the file back here; they'll see every change on a card before anything is saved. Prices and stock settings in it are for reference: an import doesn't change those on existing products.",
      },
      action: { label: `Download product details (${name})`, file: { url: `/api/products/export?${query}`, filename: `product-details-${name.replace(/ /g, "_")}.xlsx` } },
    };
  },
};

const showImport: HelpTool = {
  page: "*",
  status: "Finding your imports…",
  def: {
    name: "show_import",
    description:
      "Bring back the card for a recent mass import, so the user can apply it, download its review file, or UNDO it. Use when they ask to undo an import, ask what an import changed, or lost the card. You cannot apply or undo an import yourself: only the buttons on the card do that.",
    input_schema: { type: "object", properties: { which: { type: "number", description: "1 = the most recent (default), 2 = the one before, …" } } },
  },
  async run(input, ctx) {
    const list = (await recentBatches(ctx.userId, ctx.role, 5)).filter((b) => adapterFor(b.kind)?.canUse(ctx.role));
    if (!list.length) return { result: { found: false, note: "No imports yet." } };
    const batch = list[Math.min(list.length, Math.max(1, Math.round(Number(input.which) || 1))) - 1];
    const adapter = adapterFor(batch.kind)!;
    return {
      result: {
        found: true,
        file: batch.file_name,
        kind: batch.kind,
        status: batch.status,
        started: batch.created_at,
        applied_at: batch.applied_at,
        result: batch.result,
        counts: batch.counts,
        recent: list.map((b, i) => ({ which: i + 1, file: b.file_name, kind: b.kind, status: b.status, started: b.created_at.slice(0, 10) })),
        tell_the_user: batch.status === "applied" ? "The card has an Undo button. Undo leaves alone anything someone changed after the import." : batch.status === "proposed" ? "The card is back; nothing has changed yet." : "That import was already undone.",
      },
      action: { label: `Import: ${batch.file_name}`, import: cardFor(batch, adapter) },
    };
  },
};

const reportProblem: HelpTool = {
  page: "*",
  status: "Sending this to Blake…",
  def: {
    name: "report_problem",
    description:
      "Send a problem to Blake (who builds the portal) as a high-priority task, the same as Help → Report a bug. Use it when something on the site looks broken or wrong and you can't fix or explain it, or when the user asks for something the portal can't do and wants it added. Offer it first (\"Want me to send this to Blake?\") and call it only after they say yes. Write the title and details yourself from the conversation so the user doesn't have to retype anything: what they were trying to do, what happened instead, any error text, and what you already checked.",
    input_schema: {
      type: "object",
      properties: {
        title: { type: "string", description: "One line, e.g. \"Discount code SAVE10 shows as invalid at Sassy checkout\"." },
        details: { type: "string", description: "What they were doing, what happened, exact error wording, what you checked." },
        kind: { type: "string", enum: ["bug", "request"], description: "bug = something is broken; request = something they wish the portal did." },
      },
      required: ["title", "details"],
    },
  },
  async run(input, ctx) {
    const title = str(input.title, 130);
    if (!title) return { result: { sent: false, error: "A one-line title is needed." } };
    const details = `${input.kind === "request" ? "Request (via Sage)" : "Reported via Sage"}\n\n${str(input.details, 3500)}`;
    await callApi<{ ok: boolean; taskId: string }>(ctx, "POST", "/api/bug-report", { title, details, page: ctx.pathname ?? "" });
    return { result: { sent: true, tell_the_user: "Blake has it as a high-priority task and will follow up." } };
  },
};

const siteInventory: HelpTool = {
  page: "/inventory",
  status: "Checking stock on the sites…",
  def: {
    name: "site_inventory",
    description:
      "What each SELLING SITE shows in stock right now, per SKU: Sassy, NI, Faire and MarketTime, read live. Use for 'what does Faire show for…', 'what's out of stock on the Sassy site?', comparing the sites, or a CSV / list of SKUs and on-hand by site. This is what the sites display, not the warehouse count (get_inventory). Sassy and NI read sold out to retail at 18 or fewer on hand (wholesale under 18), or when the In stock switch is off, so qty can be above 0 with state out. State is in, out or untracked (Faire and MarketTime only: the site holds no quantity, so it sells freely). No cell for a site = not listed there. Faire's qty is on hand minus units committed to open Faire orders. Returns a tally per site, up to 40 rows, and a Download CSV button with every matching row.",
    input_schema: {
      type: "object",
      properties: {
        sites: { type: "array", items: { type: "string", enum: [...SITES] }, description: "Which sites. Omit for all four." },
        search: { type: "string", description: "Part number or product-name words, to narrow to some SKUs. Omit for everything." },
        only: {
          type: "string",
          enum: ["out", "untracked", "mismatch"],
          description: "out = out of stock on at least one of the sites asked for; untracked = no quantity on one; mismatch = the sites asked for show different quantities.",
        },
      },
    },
  },
  async run(input) {
    const sites = pickMany(input.sites, SITES);
    const asked: readonly Site[] = sites.length ? sites : SITES;
    const { rows: all, errors } = await loadSiteStock();
    const words = str(input.search, 120).toLowerCase().split(/\s+/).filter(Boolean);
    const only = pick(input.only, ["out", "untracked", "mismatch", ""] as const, "");
    const rows = all.filter((r) => {
      const cells = asked.map((s) => r[s]).filter((c): c is SiteCell => !!c);
      if (!cells.length) return false;
      const hay = (r.sku + " " + r.product).toLowerCase();
      if (!words.every((w) => hay.includes(w))) return false;
      if (only === "out") return cells.some((c) => c.state === "out");
      if (only === "untracked") return cells.some((c) => c.state === "untracked");
      if (only === "mismatch") return new Set(cells.map((c) => c.qty)).size > 1;
      return true;
    });
    const title = "Site inventory" + (sites.length ? " " + asked.map((s) => SITE_NAMES[s]).join(" " ) : "");
    const spec: ExportSpec = { title, format: "csv", sheets: [{ name: "Site inventory", table: siteStockTable(rows, asked) }] };
    return {
      result: {
        sites: Object.fromEntries(asked.map((s) => [s, siteCounts(all, s)])),
        could_not_read: errors.map((e) => ({ site: SITE_NAMES[e.site], why: e.error })),
        matching_skus: rows.length,
        rows: rows.slice(0, 40).map((r) => ({
          sku: r.sku,
          product: r.product,
          ...Object.fromEntries(asked.filter((s) => r[s]).map((s) => [s, r[s]])),
        })),
        ...(rows.length > 40 ? { note: "Only the first 40 rows are here; the CSV has all " + rows.length + "." } : {}),
        how_each_site_handles_no_stock: "See the user guide entry 'Out of stock on each site'.",
      },
      ...(rows.length
        ? { action: { label: "Download CSV (" + rows.length + " SKUs)", download: { spec, filename: exportFilename(spec) } } }
        : {}),
    };
  },
};

/* One sales order, whole. query_data can list orders and list lines, but its
   order rows carry no id to join the lines on and only a dozen columns, so
   "show me everything on SO 12345" had no answer. This reads the order, its
   lines and its shipments in one go (the same three tables the invoice uses). */
const getSalesOrder: HelpTool = {
  page: "/sales",
  status: "Opening the order…",
  def: {
    name: "get_sales_order",
    description:
      "Every detail of ONE Fishbowl sales order: bill-to and ship-to, contact, PO, status, dates, rep, terms, carrier, custom fields, total, every line and every shipment with its tracking number. Use whenever someone asks to see or check a specific sales order, what was on it, where it shipped, or its tracking. Look it up by SO number, or by the customer's PO number. If several orders match, the result lists them so you can ask which one. To FIND orders (by customer, date, status…) use query_data on sales_orders first, then call this with the number.",
    input_schema: {
      type: "object",
      properties: {
        order_number: { type: "string", description: "The Fishbowl SO number, exactly as written (e.g. 48213)." },
        customer_po: { type: "string", description: "The customer's PO number, if that is what you were given instead." },
      },
    },
  },
  async run(input) {
    const num = str(input.order_number, 60).replace(/^(so|order)\s*#?\s*/i, "").replace(/^#/, "");
    const po = str(input.customer_po, 80);
    if (!num && !po) return { result: { error: "Give an order number or a customer PO number." } };

    const ORDER =
      "id, num, status, customerid, billtoname, billtoaddress, billtocity, billtostate, billtozip, billtocountry, customercontact, email, phone, customerpo, shiptoname, shiptoaddress, shiptocity, shiptostate, shiptozip, shiptocountry, datecreated, dateissued, datecompleted, totalprice, channel, salesman, payment_terms, fob_point, carrier, ship_service, customfields";
    const find = (col: "num" | "customerpo", value: string, exact: boolean) => {
      // The full table, not sales_orders_current: that view leaves out the
      // created / issued dates and the invoice fields.
      const q = supabaseServer.from("sales_orders_raw").select(ORDER).order("id", { ascending: false }).limit(12);
      return exact ? q.eq(col, value) : q.ilike(col, "%" + value.replace(/[%_\\]/g, "") + "%");
    };
    // Exact first; a near match only when nothing has that exact number.
    const col = num ? "num" : "customerpo";
    const value = num || po;
    let { data, error } = await find(col, value, true);
    if (!error && !data?.length) ({ data, error } = await find(col, value, false));
    if (error) throw new Error("The order could not be read (" + error.message + ").");
    // While a sync is landing the table briefly holds two copies of an order.
    const seen = new Set<unknown>();
    const orders = ((data ?? []) as unknown as Record<string, unknown>[]).filter((o) => !seen.has(o.id) && seen.add(o.id)).slice(0, 6);
    if (!orders.length) {
      return { result: { found: false, tell_the_user: "No sales order has that " + (num ? "number" : "PO number") + ". Orders arrive from Fishbowl a few times a day, so one entered in the last few hours may not be here yet." } };
    }
    if (orders.length > 1) {
      return {
        result: {
          found: "several",
          ask_which: orders.map((o) => ({
            order_number: o.num,
            customer: o.billtoname,
            customer_po: o.customerpo,
            status: o.status,
            created: o.datecreated,
            total: o.totalprice,
          })),
        },
      };
    }

    const o = orders[0];
    const soid = o.id as number;
    const [items, ships] = await Promise.all([
      supabaseServer
        .from("so_items_current")
        .select("solineitem, productnum, description, typename, qtyordered, qtyfulfilled, totalprice, totalcost")
        .eq("soid", soid)
        .order("solineitem", { ascending: true })
        .limit(500),
      supabaseServer
        .from("so_shipments_raw")
        .select("shipmentnum, dateshipped, carrier, tracking_num, carton_num")
        .eq("soid", soid)
        .order("carton_num", { ascending: true })
        .limit(200),
    ]);
    if (items.error) throw new Error("The order's lines could not be read (" + items.error.message + ").");

    type Line = { solineitem: number | null; productnum: string | null; description: string | null; typename: string | null; qtyordered: number | null; qtyfulfilled: number | null; totalprice: number | null; totalcost: number | null };
    const lines = (items.data ?? []) as Line[];
    const sum = (k: "totalprice" | "totalcost" | "qtyordered" | "qtyfulfilled", only?: (l: Line) => boolean) =>
      Math.round(lines.filter(only ?? (() => true)).reduce((t, l) => t + (Number(l[k]) || 0), 0) * 100) / 100;
    const isSale = (l: Line) => (l.typename ?? "").toLowerCase() === "sale";
    const address = (a: unknown, c: unknown, st: unknown, z: unknown, country: unknown) =>
      [a, [c, st].filter(Boolean).join(", "), z, country].filter(Boolean).join(" · ") || null;

    type Ship = { shipmentnum: string | null; dateshipped: string | null; carrier: string | null; tracking_num: string | null; carton_num: number | null };
    const shipments = ((ships.data ?? []) as Ship[]).filter((sh) => (sh.tracking_num ?? "").trim());

    return {
      result: {
        found: true,
        order_number: o.num,
        status: o.status,
        channel: o.channel,
        customer: { id: o.customerid, name: o.billtoname, contact: o.customercontact, email: o.email, phone: o.phone },
        customer_po: o.customerpo,
        bill_to: { name: o.billtoname, address: address(o.billtoaddress, o.billtocity, o.billtostate, o.billtozip, o.billtocountry) },
        ship_to: { name: o.shiptoname, address: address(o.shiptoaddress, o.shiptocity, o.shiptostate, o.shiptozip, o.shiptocountry) },
        dates: { created: o.datecreated, issued: o.dateissued, completed: o.datecompleted },
        sales_rep: o.salesman,
        payment_terms: o.payment_terms,
        fob_point: o.fob_point,
        carrier: o.carrier,
        ship_service: o.ship_service,
        custom_fields: o.customfields,
        order_total: o.totalprice,
        lines: lines.map((l) => ({
          line: l.solineitem,
          part: l.productnum,
          description: l.description,
          type: l.typename,
          ordered: l.qtyordered,
          fulfilled: l.qtyfulfilled,
          price: l.totalprice,
          cost: l.totalcost,
        })),
        line_totals: {
          lines: lines.length,
          units_ordered: sum("qtyordered", isSale),
          units_fulfilled: sum("qtyfulfilled", isSale),
          price: sum("totalprice"),
          cost: sum("totalcost"),
        },
        shipments: shipments.map((sh) => ({
          shipment: sh.shipmentnum,
          shipped: sh.dateshipped,
          carrier: sh.carrier,
          tracking: sh.tracking_num,
          carton: sh.carton_num,
        })),
        ...(ships.error ? { shipments_note: "Shipments could not be read just now." } : {}),
        how_to_show_it:
          "Lead with the order number, customer, status and total. Then bill-to and ship-to, the dates, and a table of the lines. Give tracking numbers if there are any. Leave out fields that are empty.",
      },
      ...(o.customerid
        ? { action: { label: "Open " + String(o.billtoname ?? "the customer"), href: "/customers/" + encodeURIComponent(String(o.customerid)) } }
        : {}),
    };
  },
};

const STATIC_TOOLS: HelpTool[] = [
  projectRead, projectWrite,
  studioTool,
  getSalesOrder,
  siteInventory,
  getProductCopy,
  updateProductCopy,
  setFragranceNotes,
  checkEmailConnection,
  updateDiscountCode,
  updateSalesRep,
  previewImportFile,
  proposeImport,
  proposeProducts,
  newProductTemplate,
  productDetailsSheet,
  showImport,
  reportProblem,
  inventoryJournal,
  purchasingPlan,
  recipeLookup,
  setOrderingRule,
  importAmazonSettlement,
  importArAging,
  investigateAmazonFishbowl,
  recallConversations,
  readGuide,
  proposePublishing,
  createEmailTemplate,
  createEmailAutomation,
  updateEmailTemplate,
  createEmailSequence,
  findImages,
  getKeyDates,
  marketingPlanContext,
  getMarketingPlan,
  saveMarketingPlan,
  updatePlanItems,
  createTask,
  updateTask,
  createSocialPost,
  createBlogPost,
  discountProductOptions,
  createDiscountCode,
  ...dataTools,
];

/** The tools this role may use — each needs access to its page ("*" = any signed-in staff). */
export function toolsForRole(role: UserRole, viewerId?: string): HelpTool[] {
  // Same rule as the page guard: the most specific page decides.
  const ok = (t: HelpTool) =>
    (t.page === "*" || canOpenPath(role, t.page, canUseAmazonPayments(viewerId, role))) && (!t.changesCatalog || canEditCatalog(role));
  return [...reportTools(role, viewerId).filter(ok), ...STATIC_TOOLS.filter(ok)];
}

/** Run a tool; errors come back as a result Claude can explain, never a throw. */
export async function runHelpTool(
  tools: HelpTool[],
  name: string,
  input: Record<string, unknown>,
  ctx: ToolContext,
): Promise<ToolResult> {
  const tool = tools.find((t) => t.def.name === name);
  if (!tool) return { result: { error: `That action isn't available to you: ${name}` } };
  try {
    return await tool.run(input, ctx);
  } catch (e) {
    if (!ctx.direct) console.error(`[sage:${name}]`, e);
    return { result: { error: e instanceof Error ? e.message : String(e) } };
  }
}

export function toolStatus(tools: HelpTool[], name: string): string {
  return tools.find((t) => t.def.name === name)?.status ?? "Working on it…";
}
