"use client";

import { useEffect } from "react";
import { useUser } from "@/components/UserContext";
import { useFragrance } from "@/components/dashboard/DashboardHero";
import FragranceArt from "@/components/dashboard/FragranceArt";

/** The dashboard's own illustration, confined to the edge of the app bar. */
export function FragranceTrim() {
  const { hue } = useFragrance();
  return <span className="fragrance-trim" aria-hidden="true"><FragranceArt hue={hue} /></span>;
}

/**
 * Carries the fragrance out to the whole shell: the backdrop behind the glass,
 * the sidebar's active row, the top bar's title and Sage follow it (the
 * `html[data-fragrance]` rules in app/globals.css). Renders nothing.
 *
 * For everyone on the team. The fragrance is the day's unless the person
 * picked one on their dashboard (remembered in their browser).
 */
export default function FragranceTheme() {
  const { profile } = useUser();
  const { hue } = useFragrance();
  const on = !!profile;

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
