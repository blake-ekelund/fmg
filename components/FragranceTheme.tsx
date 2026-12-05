"use client";

import { useEffect } from "react";
import { useUser } from "@/components/UserContext";
import { canSwitchDashboards } from "@/lib/dashboardPeople";
import { useFragrance } from "@/components/dashboard/DashboardHero";

/**
 * Carries Blake's dashboard fragrance out to the whole shell: the backdrop
 * behind the glass, the sidebar's active row and the top bar's title follow it
 * (the `html[data-fragrance]` rules in app/globals.css). Renders nothing.
 *
 * Blake's own view only. While he views as someone else the attribute comes
 * off, so he sees the portal as they do.
 */
export default function FragranceTheme() {
  const { profile, viewingAs } = useUser();
  const { hue } = useFragrance();
  const on = canSwitchDashboards(profile?.id) && !viewingAs;

  useEffect(() => {
    const root = document.documentElement;
    if (!on) return;
    root.dataset.fragrance = hue.name;
    root.style.setProperty("--hue-pale", hue.pale);
    root.style.setProperty("--hue-mid", hue.mid);
    root.style.setProperty("--hue-deep", hue.deep);
    return () => {
      delete root.dataset.fragrance;
      for (const v of ["--hue-pale", "--hue-mid", "--hue-deep"]) root.style.removeProperty(v);
    };
  }, [on, hue]);

  return null;
}
