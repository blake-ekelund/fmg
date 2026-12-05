"use client";

import { hueVars, useFragrance } from "@/components/dashboard/DashboardHero";
import FragranceArt from "@/components/dashboard/FragranceArt";

/**
 * The sign-in and forgot-password pages in the portal's fragrance look, before
 * anyone is signed in: the root carries data-fragrance and the --hue-* colours
 * (so the navy and gold tokens become the fragrance, as in the shell), and the
 * card can wear the fragrance's drawing. The fragrance is the day's, or the one
 * this browser last picked on the dashboard.
 */
export function AuthRoot({ children }: { children: React.ReactNode }) {
  const { hue } = useFragrance();
  return (
    <div
      data-fragrance={hue.name}
      style={hueVars(hue)}
      className="min-h-screen w-full lg:grid lg:grid-cols-[1.05fr_minmax(420px,0.95fr)]"
    >
      {children}
    </div>
  );
}

/** The fragrance's drawing, filling its (relative) parent behind the content. */
export function AuthArt() {
  const { hue } = useFragrance();
  return <FragranceArt key={hue.name} hue={hue} />;
}
