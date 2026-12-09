import { supabaseServer } from "@/lib/supabaseServer";
import { isStaffProfile } from "@/lib/staff";

/**
 * Where a rep on the roster stands with the portal, worked out from the login
 * that shares their email:
 *   member  — has a rep login and has opened their invitation
 *   invited — a rep login exists but the invitation hasn't been opened yet
 *   staff   — signs in as FMG staff (never invite: it would replace that access)
 * No entry means no portal login at all.
 */
export type RepPortalStatus = "member" | "invited" | "staff";

type ProfileRow = { id: string; email: string | null; access: string | null; first_name: string | null };

/** Status per lowercased email. Never throws: a failed lookup just shows no status. */
export async function portalStatusByEmail(emails: string[]): Promise<Map<string, RepPortalStatus>> {
  const out = new Map<string, RepPortalStatus>();
  const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (wanted.length === 0) return out;

  try {
    const profiles: ProfileRow[] = [];
    // Chunked so a long roster never overruns the request URL.
    for (let i = 0; i < wanted.length; i += 100) {
      const { data, error } = await supabaseServer
        .from("profiles")
        .select("id, email, access, first_name")
        .in("email", wanted.slice(i, i + 100));
      if (error) throw new Error(error.message);
      profiles.push(...((data ?? []) as ProfileRow[]));
    }

    await Promise.all(
      profiles.map(async (p) => {
        const email = (p.email ?? "").toLowerCase();
        if (!email) return;
        if (isStaffProfile(p)) {
          out.set(email, "staff");
          return;
        }
        if (p.access !== "rep") return;
        // Opening the invitation confirms the email and signs them in once.
        const { data } = await supabaseServer.auth.admin.getUserById(p.id);
        const u = data?.user;
        out.set(email, u && (u.email_confirmed_at || u.last_sign_in_at) ? "member" : "invited");
      }),
    );
  } catch (e) {
    console.error("[portal] rep status lookup failed", e);
  }
  return out;
}
