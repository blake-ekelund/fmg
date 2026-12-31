import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { services, type ServiceKey, type ServiceStatus, type StatusReport } from "@/lib/assistant/integrationCatalog";
import { markettimeConfigured } from "@/lib/markettime";
import { faireConfigured } from "@/lib/faire";
import { amazonConfigured } from "@/lib/amazonSpApi";
import { fishbowlConfigured } from "@/lib/fishbowl";
import { synapseConfigured, feesConfigured } from "@/lib/pointb";
import { configuredCarriers } from "@/lib/carrierTracking";
import { stripeConfigured } from "@/lib/stripe";
import { metaConfigured } from "@/lib/social/meta";
import { vaultReady } from "@/lib/images/higgsfieldProvider";
import { unsplashConfigured } from "@/lib/unsplash";
import { resendConfigured } from "@/lib/email/sender";
import { resendApiConfigured } from "@/lib/email/resend";
import { slackConfigured } from "@/lib/slack";

const headers = { "Cache-Control": "private, no-store" };
const unavailable: ServiceStatus = { state: "Unavailable", detail: "FMG couldn’t read this status. Try refreshing." };
const setup = (ready: boolean, detail: string): ServiceStatus => ({
  state: ready ? "Configured" : "Setup needed",
  detail: ready ? detail : "FMG could not find all the settings for this service.",
});

function stamp(value?: string) {
  if (!value || !Number.isFinite(Date.parse(value))) return "no record";
  return new Date(value).toLocaleString("en-US", {
    timeZone: "America/Chicago", timeZoneName: "short", month: "short", day: "numeric",
    year: "numeric", hour: "numeric", minute: "2-digit",
  });
}

// Read local setup flags and narrow metadata only. Opening Brain never runs a
// sync, calls a provider or returns identifiers, secrets or raw error bodies.
async function check(key: ServiceKey, userId: string, access: UserRole, signal: AbortSignal): Promise<ServiceStatus> {
  switch (key) {
    case "markettime": return setup(markettimeConfigured(), "Order and inventory settings are present.");
    case "faire": return setup(faireConfigured(), "The marketplace account is set up for FMG.");
    case "amazon": return access === "owner" ? setup(amazonConfigured(), "Listing access is set up. Settlement reports are imported separately.")
      : { state: "Owner only", detail: "Only the owner can check Amazon listing access." };
    case "shopify": {
      if (process.env.SHOPIFY_STORE_DOMAIN?.trim() && process.env.SHOPIFY_ADMIN_API_TOKEN?.trim())
        return setup(true, "Store and account settings are present.");
      const {data, error} = await db.from("app_settings").select("key").eq("key", "shopify_access_token")
        .not("value", "is", null).neq("value", "").abortSignal(signal).maybeSingle();
      return error ? unavailable : setup(!!data, "FMG has a saved Shopify authorization.");
    }
    case "fishbowl": {
      if (!fishbowlConfigured()) return setup(false, "");
      const [sales, stock] = await Promise.all([
        db.from("sales_uploads").select("created_at,status").ilike("original_filename_orders", "Fishbowl sync%")
          .order("created_at", {ascending: false}).limit(1).abortSignal(signal).maybeSingle(),
        db.from("inventory_uploads").select("created_at").ilike("original_filename", "Fishbowl sync%")
          .order("created_at", {ascending: false}).limit(1).abortSignal(signal).maybeSingle(),
      ]);
      const failed = sales.data?.status === "failed";
      const label = failed ? "Sales import failed" : sales.data?.status === "processing" ? "Sales import started" : "Sales import";
      const detail = label + " · " + (sales.error ? "unavailable" : stamp(sales.data?.created_at)) +
        ". Inventory · " + (stock.error ? "unavailable" : stamp(stock.data?.created_at)) + ".";
      return {state: failed ? "Needs review" : "Configured", detail};
    }
    case "point-b": {
      const stock = synapseConfigured(), fees = feesConfigured();
      if (!stock && !fees) return setup(false, "");
      const snapshot = stock ? await db.from("pointb_inventory").select("synced_at")
        .order("synced_at", {ascending: false}).limit(1).abortSignal(signal).maybeSingle() : null;
      return {
        state: stock && fees ? "Configured" : "Partial setup",
        detail: (stock ? "Warehouse snapshot · " + (snapshot?.error ? "unavailable" : stamp(snapshot?.data?.synced_at)) : "Warehouse setup needed") +
          ". " + (fees ? "Fee access is set up." : "Fee access needs setup."),
      };
    }
    case "tracking": {
      const carriers = configuredCarriers().map(c => c === "fedex" ? "FedEx" : c.toUpperCase());
      return setup(!!carriers.length, "Tracking set up for " + carriers.join(", ") + ".");
    }
    case "stripe": return setup(stripeConfigured(), "The team’s payment settings are present.");
    case "quickbooks-online": return {state: "Transition plan", detail: "FMG provides a checklist and journal preparation. There is no direct Online sync here."};
    case "quickbooks-desktop": return {state: "Via Fishbowl", detail: "FMG reads Desktop mappings through Fishbowl. Check postings in the books."};
    case "meta": return setup(metaConfigured(), "Open Social accounts to verify page access for each brand.");
    case "higgsfield": {
      if (!canOpenPath(access, "/marketing/ai-images")) return {state: "Unavailable", detail: "Your role does not include AI image settings."};
      if (!vaultReady()) return setup(false, "");
      const {data, error} = await db.from("higgsfield_connections").select("slot").in("slot", ["team", userId]).abortSignal(signal);
      if (error) return unavailable;
      const team = data.some(row => row.slot === "team");
      const personal = data.some(row => row.slot === userId);
      return setup(team || personal, team && personal ? "Team and personal accounts are set up." : team ? "Team account is set up." : "Your personal account is set up.");
    }
    case "unsplash": return setup(unsplashConfigured(), "Stock photo search is set up.");
    case "resend": return resendApiConfigured() && !resendConfigured()
      ? {state: "Partial setup", detail: "The sending domain still needs setup."}
      : setup(resendConfigured(), "Sending settings are present. Check Deliverability for recent results.");
    case "outlook": {
      const {data, error} = await db.from("user_email_accounts").select("status").eq("user_id", userId).abortSignal(signal).maybeSingle();
      if (error) return unavailable;
      if (!data || data.status === "disconnected") return {state: "Disconnected", detail: "Open Email connection to connect your own mailbox."};
      return data.status === "connected" ? {state: "Connected", detail: "Your mailbox is marked connected in FMG."}
        : {state: "Needs review", detail: "Check your mailbox under Email connection."};
    }
    case "slack": {
      if (!slackConfigured()) return setup(false, "");
      const {data, error} = await db.from("slack_events").select("created_at").eq("authorized", true)
        .not("answer", "is", null).order("created_at", {ascending: false}).limit(1).abortSignal(signal).maybeSingle();
      return setup(true, "Last answered question · " + (error ? "unavailable" : stamp(data?.created_at)) + ".");
    }
    case "anthropic": return setup(!!process.env.ANTHROPIC_API_KEY?.trim(), "Sage has a model provider configured.");
  }
}

export async function GET(request: Request) {
  const user = await requireInternalUser(request);
  if (!user || !canOpenPath(user.access as UserRole, "/brain"))
    return Response.json({error: "Sign in with an FMG staff account."}, {status: 403, headers});
  const signal = AbortSignal.timeout(4000);
  const results = await Promise.all(services.map(async ({key}) =>
    [key, await check(key, user.id, user.access as UserRole, signal).catch(() => unavailable)] as const));
  const report: StatusReport = {checkedAt: new Date().toISOString(), services: Object.fromEntries(results) as StatusReport["services"]};
  return Response.json(report, {headers});
}
