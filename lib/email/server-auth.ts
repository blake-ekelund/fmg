import { createClient } from "@supabase/supabase-js";
import { supabaseServer } from "@/lib/supabaseServer";
import { staffSessionReady } from "@/lib/staffSecurity";
import { isStaffProfile } from "@/lib/staff";
import { canEditCatalog, CATALOG_READ_ONLY_MESSAGE } from "@/lib/catalogAccess";
import { openActor } from "@/lib/actorContext";

/**
 * Validate the Supabase access token from a request's Authorization header and
 * return the authenticated user, or null if the token is missing/invalid.
 *
 * The browser passes its current session token in the `Authorization: Bearer …`
 * header on calls to our API routes. We hand that token to Supabase to verify
 * it server-side (cheap — same as any other Supabase auth call).
 */
export async function getAuthUser(
  request: Request,
): Promise<{ id: string; email: string | null; aal: string | null; recovering: boolean; verifiedFactor: boolean } | null> {
  const header = request.headers.get("authorization") ?? request.headers.get("Authorization");
  if (!header) return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  const token = match[1].trim();
  if (!token) return null;

  const client = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  const { data, error } = await client.auth.getUser(token);
  if (error || !data?.user) return null;
  // Supabase has just vouched for the token, so its own claims can be read:
  // how far the sign-in went (aal2 = the second step was done) and how it began.
  const claims = tokenClaims(token);
  const methods = Array.isArray(claims.amr) ? (claims.amr as { method?: unknown }[]).map((m) => (typeof m === "string" ? m : m?.method)) : [];
  return {
    id: data.user.id,
    email: data.user.email ?? null,
    aal: typeof claims.aal === "string" ? claims.aal : null,
    verifiedFactor: !!data.user.factors?.some((factor) => factor.status === "verified" && factor.factor_type === "totp"),
    recovering: methods.includes("recovery"),
  };
}

function tokenClaims(token: string): Record<string, unknown> {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export type AuthProfile = {
  id: string;
  firstName?: string;
  email: string | null;
  /** Null for anyone who isn't staff or a rep: store sign-ups have a profile too. */
  access: string | null;
  rep_agency_code: number | null;
  /** "aal2" once two-step sign-in was passed for this session. */
  aal?: string | null;
  /** The session began from a password-reset email. */
  recovering?: boolean;
  verifiedFactor?: boolean;
};

/**
 * Verify the caller's token AND load their profile (role + rep agency) via the
 * service-role client. Returns null if unauthenticated. Use as the basis for
 * the role guards below.
 */
export async function getAuthProfile(request: Request): Promise<AuthProfile | null> {
  // For the activity log: must be opened before the first await (lib/actorContext.ts).
  const actor = openActor();
  const user = await getAuthUser(request);
  if (!user) return null;

  // Read the role (+ rep agency). The portal columns may not be migrated yet, so
  // fall back to the base columns if rep_agency_code is missing — otherwise every
  // internal route that uses these guards would fail until the migration is run.
  const full = await supabaseServer
    .from("profiles")
    .select("id, email, access, first_name, rep_agency_code")
    .eq("id", user.id)
    .maybeSingle();

  let row = full.data as
    | { id: string; email: string | null; access: string | null; first_name?: string | null; rep_agency_code: number | null }
    | null;

  if (full.error && /rep_agency_code/i.test(full.error.message)) {
    const base = await supabaseServer
      .from("profiles")
      .select("id, email, access, first_name")
      .eq("id", user.id)
      .maybeSingle();
    const b = base.data as { id: string; email: string | null; access: string | null; first_name?: string | null } | null;
    row = b ? { ...b, rep_agency_code: null } : null;
  }

  if (!row) return { id: user.id, email: user.email, access: null, rep_agency_code: null, aal: user.aal, recovering: user.recovering };
  // A shopper's profile carries a staff role but no name: it grants nothing.
  const access = row.access === "rep" || isStaffProfile(row) ? row.access : null;
  // From here on, what this request saves is logged under this person's name.
  if (access) actor.id = row.id;
  return {
    id: row.id,
    firstName: row.first_name?.trim() || undefined,
    email: row.email ?? user.email,
    access,
    rep_agency_code: row.rep_agency_code ?? null,
    aal: user.aal,
    recovering: user.recovering,
    verifiedFactor: user.verifiedFactor,
  };
}

/**
 * Guard for INTERNAL-only API routes. Returns the profile for a signed-in team
 * member, or null for anonymous callers AND external reps (access='rep').
 * External reps must never reach internal endpoints, which run with the
 * service-role key and would otherwise expose all-agency data.
 *
 * Enforce both steps and password age independently of the client.
 */
export async function requireInternalUser(request: Request): Promise<AuthProfile | null> {
  const profile = await requireStaffAnyStep(request);
  if (!profile) return null;
  if (!(await staffSessionReady(profile))) return null;
  return profile;
}

/**
 * A signed-in team member, whether or not they have passed two-step sign-in.
 * ONLY for the routes that get someone through it (app/api/auth/security).
 */
export async function requireStaffAnyStep(request: Request): Promise<AuthProfile | null> {
  const profile = await getAuthProfile(request);
  if (!profile || profile.access === "rep" || profile.access === null) return null;
  return profile;
}

/**
 * Guard for routes that CHANGE the catalog (products, bundles, inventory,
 * discounts, image-library edits). Staff only, and not the view-only roles in
 * lib/catalogAccess.ts. Returns a ready 401/403 response to send back, or the
 * profile when the caller may write.
 */
export async function requireCatalogEditor(
  request: Request,
): Promise<{ profile: AuthProfile; denied: null } | { profile: null; denied: Response }> {
  const profile = await requireInternalUser(request);
  if (!profile) {
    return { profile: null, denied: Response.json({ error: "Not authenticated" }, { status: 401 }) };
  }
  if (!canEditCatalog(profile.access)) {
    return { profile: null, denied: Response.json({ error: CATALOG_READ_ONLY_MESSAGE }, { status: 403 }) };
  }
  return { profile, denied: null };
}

/**
 * Is this email address a fully-provisioned INTERNAL FMG team member?
 *
 * Used by the Slack assistant, which has no Supabase session to guard — it
 * resolves the Slack user's verified email and must decide whether to answer.
 * The rule mirrors `requireInternalUser`: a profile must exist with a non-null
 * access role that is NOT 'rep'. Anyone without a matching internal profile
 * (external reps, unknown addresses) is rejected. Email match is
 * case-insensitive; a blank/absent email is never internal.
 */
export async function isInternalEmail(email: string | null | undefined): Promise<boolean> {
  const clean = (email ?? "").trim().toLowerCase();
  if (!clean) return false;

  const { data, error } = await supabaseServer
    .from("profiles")
    .select("access, first_name")
    .ilike("email", clean)
    .maybeSingle();

  if (error || !data) return false;
  return isStaffProfile(data as { access: string | null; first_name: string | null });
}

/**
 * Guard for the rep PORTAL API routes. Returns the rep's id + agency code, or
 * null unless the caller is a fully-provisioned rep (access='rep' with an
 * agency assigned). The agency code comes from the profile — NEVER from the
 * request — so a rep can only ever see their own agency.
 */
export async function requireRep(
  request: Request,
): Promise<{ id: string; agencyCode: number } | null> {
  const profile = await getAuthProfile(request);
  if (!profile || profile.access !== "rep" || profile.rep_agency_code == null) return null;
  return { id: profile.id, agencyCode: profile.rep_agency_code };
}

/**
 * Resolve WHICH agency's portal data to serve — the single, deliberate
 * exception to the profile-only rule above.
 *
 * - A provisioned rep always gets their own agency from their profile. Any
 *   ?agencyCode= they send is ignored outright, so the isolation boundary in
 *   `requireRep` is unchanged for every real portal user.
 * - An internal OWNER or ADMIN may pass ?agencyCode= to preview a rep's view
 *   from Team → Rep Portal Preview. This grants no new data: those two roles
 *   already read every agency's customers through the internal endpoints. It
 *   only re-slices what they can already see, so support can answer "what does
 *   this rep actually see?".
 *
 * Note the ordering — the rep branch is checked FIRST and returns before the
 * request is ever consulted. Everyone else (viewers, sales, marketing,
 * anonymous) gets null.
 */
export async function resolvePortalAgency(
  request: Request,
): Promise<{ agencyCode: number; preview: boolean } | null> {
  const profile = await getAuthProfile(request);
  if (!profile) return null;

  if (profile.access === "rep") {
    if (profile.rep_agency_code == null) return null;
    return { agencyCode: profile.rep_agency_code, preview: false };
  }

  if (profile.access !== "owner" && profile.access !== "admin") return null;

  if (!(await staffSessionReady(profile))) return null;
  const raw = new URL(request.url).searchParams.get("agencyCode");
  const code = Number(raw);
  if (!raw || !Number.isInteger(code)) return null;

  return { agencyCode: code, preview: true };
}
