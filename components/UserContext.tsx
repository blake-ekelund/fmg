"use client";

import { createContext, useContext, useEffect, useState, useCallback } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { isStaffProfile } from "@/lib/staff";
import { PEOPLE, canSwitchDashboards, type DashboardPerson } from "@/lib/dashboardPeople";
import { useViewAs } from "@/lib/viewAs";

export type UserRole =
  | "owner"
  | "admin"
  | "user"
  | "sales"
  | "marketing"
  | "investor"
  // Ecommerce operations — the day-to-day storefront, catalog, and marketing
  // surface. No financials, no customer/sales analysis, no team admin.
  | "operations"
  // External independent sales reps. Isolated to /portal (no internal chrome);
  // scoped to their own agency via profiles.rep_agency_code.
  | "rep";

type UserProfile = {
  id: string;
  first_name: string;
  email: string;
  access: UserRole;
  /** Public URL of the staff member's profile photo; null → initials. */
  avatar_url?: string | null;
  /** Only set for access='rep': the sales agency this rep may view. */
  rep_agency_code?: number | null;
  /** Reserved for the deferred principals-see-everyone feature. */
  rep_is_principal?: boolean | null;
};

type UserContextValue = {
  /** Staff and reps only. A store account signed in here gets none. While
   *  Blake views the app as someone, `access` is THEIR role, so every menu,
   *  page guard and card shows what they'd see; id and name stay his. */
  profile: UserProfile | null;
  /** The signed-in profile with its own role, whatever is being viewed. */
  realProfile: UserProfile | null;
  /** Who Blake is viewing the app as, or null. */
  viewingAs: DashboardPerson | null;
  /** Signed in with a store (shopper) account, which can't use FMG. */
  storeAccount: boolean;
  loading: boolean;
  reload: () => void;
};

const UserCtx = createContext<UserContextValue>({
  profile: null,
  realProfile: null,
  viewingAs: null,
  storeAccount: false,
  loading: true,
  reload: () => {},
});

/** Staff and reps; anything else is a store sign-up. */
const allowed = (p: UserProfile | null) => !!p && (p.access === "rep" || isStaffProfile(p));

export function UserProvider({ children }: { children: React.ReactNode }) {
  const [profile, setRawProfile] = useState<UserProfile | null>(null);
  const [storeAccount, setStoreAccount] = useState(false);
  const [loading, setLoading] = useState(true);
  const setProfile = useCallback((p: UserProfile | null) => {
    setStoreAccount(!!p && !allowed(p));
    setRawProfile(allowed(p) ? p : null);
  }, []);

  // Fetch the profile row for a given auth user id. Uses the same browser
  // client instance that performs sign-in (lib/supabase/browser) so the
  // session/Authorization header are guaranteed to be in sync — the previous
  // split across two clients was why fresh sign-ins hung on the spinner.
  // Cast to the untyped client: the generated types/supabase.ts profiles Row
  // omits rep_agency_code / rep_is_principal, so a typed select would not compile.
  const loadProfile = useCallback(async (userId: string | undefined) => {
    if (!userId) {
      setProfile(null);
      setStoreAccount(false);
      setLoading(false);
      return;
    }

    const client = supabaseBrowser() as unknown as SupabaseClient;
    const full = await client
      .from("profiles")
      .select("id, first_name, email, access, avatar_url, rep_agency_code, rep_is_principal")
      .eq("id", userId)
      .single();

    // avatar_url is a newer column; until its migration is pushed the select
    // above errors. Fall back to the base columns so the whole app doesn't hang
    // on the spinner waiting for a profile that never loads.
    if (full.error && /avatar_url/i.test(full.error.message)) {
      const { data } = await client
        .from("profiles")
        .select("id, first_name, email, access, rep_agency_code, rep_is_principal")
        .eq("id", userId)
        .single();
      setProfile(data as UserProfile | null);
    } else {
      setProfile(full.data as UserProfile | null);
    }
    setLoading(false);
  }, [setProfile]);

  useEffect(() => {
    const supabase = supabaseBrowser();

    // Initial load (covers the already-authenticated first paint).
    supabase.auth.getUser().then(({ data }) => loadProfile(data.user?.id));

    // Reload whenever auth state changes — critically on SIGNED_IN after a
    // client-side sign-in navigation, which does not remount this provider.
    // Defer out of the callback with setTimeout(0): calling Supabase methods
    // synchronously inside onAuthStateChange can deadlock the auth lock.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      const userId = session?.user?.id;
      setTimeout(() => loadProfile(userId), 0);
    });

    return () => subscription.unsubscribe();
  }, [loadProfile]);

  const reload = useCallback(() => {
    supabaseBrowser().auth.getUser().then(({ data }) => loadProfile(data.user?.id));
  }, [loadProfile]);

  // View as: only Blake, and only someone other than himself.
  const picked = useViewAs();
  const viewingAs = profile && canSwitchDashboards(profile.id) && picked && picked !== "blake" ? picked : null;
  const [theirRole, setTheirRole] = useState<{ who: DashboardPerson; access: UserRole } | null>(null);
  useEffect(() => {
    if (!viewingAs) return;
    let live = true;
    const name = PEOPLE.find((p) => p.key === viewingAs)!.name;
    (supabaseBrowser() as unknown as SupabaseClient)
      .from("profiles")
      .select("access")
      .ilike("first_name", name)
      .neq("access", "rep")
      .limit(1)
      .maybeSingle()
      .then(({ data }) => {
        const access = (data as { access: UserRole } | null)?.access;
        if (live && access) setTheirRole({ who: viewingAs, access });
      });
    return () => {
      live = false;
    };
  }, [viewingAs]);
  const viewedAccess: UserRole | null = viewingAs
    ? theirRole?.who === viewingAs
      ? theirRole.access
      : (PEOPLE.find((p) => p.key === viewingAs)!.access as UserRole)
    : null;
  const shown = profile && viewedAccess ? { ...profile, access: viewedAccess } : profile;

  return (
    <UserCtx.Provider value={{ profile: shown, realProfile: profile, viewingAs, storeAccount, loading, reload }}>
      {children}
    </UserCtx.Provider>
  );
}

export function useUser() {
  return useContext(UserCtx);
}
