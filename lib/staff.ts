/**
 * Who counts as FMG staff. Shoppers and staff share one sign-in system (the
 * stores and FMG use the same Supabase project), and every sign-up gets a
 * `profiles` row, so a profile alone proves nothing.
 *
 * Staff = a staff role AND a name: staff are always added with one (Team's
 * invite, scripts/add-team-member.mjs), store sign-ups never have one. Reps
 * (access 'rep') are external and handled on their own. The database's
 * auth_is_internal() follows the same rule (migration 20261202010000).
 *
 * No server-only imports: the browser uses it too.
 */
export const STAFF_ROLES = ["owner", "admin", "user", "sales", "marketing", "investor", "operations"] as const;

export function isStaffProfile(p: { access?: string | null; first_name?: string | null } | null | undefined): boolean {
  return !!p && (STAFF_ROLES as readonly string[]).includes(p.access ?? "") && !!p.first_name?.trim();
}
