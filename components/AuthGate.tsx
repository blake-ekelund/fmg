"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/browser";
import { authRouteDecision } from "@/lib/authRoutes";
import type { UserRole } from "./UserContext";
import { getDefaultRoute } from "./navConfig";

export default function AuthGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = supabaseBrowser();
  const router = useRouter();
  const pathname = usePathname();

  const [checked, setChecked] = useState(false);

  useEffect(() => {
    let active = true;
    async function checkAuth() {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!active) return;
      const decision = authRouteDecision(pathname, !!session);
      if (decision === "sign-in") {
        router.replace("/auth/sign-in");
        return;
      }

      if (session && decision === "home") {
        // Fetch role to determine correct landing page
        const { data: profile } = await supabase
          .from("profiles")
          .select("access")
          .eq("id", session.user.id)
          .single();

        if (!active) return;
        const row = profile as { access: string } | null;
        const role = (row?.access ?? "user") as UserRole;
        router.replace(getDefaultRoute(role));
        return;
      }

      setChecked(true);
    }

    void checkAuth();
    return () => { active = false; };
  }, [pathname, router, supabase]);

  // Block render until auth is resolved
  if (!checked) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-gray-500">
        Loading…
      </div>
    );
  }

  return <>{children}</>;
}
