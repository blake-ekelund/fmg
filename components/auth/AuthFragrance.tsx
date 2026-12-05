"use client";

import { HUES, hueVars } from "@/components/dashboard/DashboardHero";
import FragranceArt from "@/components/dashboard/FragranceArt";

/**
 * The sign-in and forgot-password pages in the portal's fragrance look, before
 * anyone is signed in: the root carries data-fragrance and the --hue-* colours
 * (so the navy and gold tokens become the fragrance, as in the shell), and the
 * card can wear the fragrance's drawing. The opener is always Sea Salt, the
 * best-selling fragrance; the day's colour and a person's own pick start once
 * they are in.
 */
const hue = HUES.find((h) => h.name === "Sea Salt") ?? HUES[0];

export function AuthRoot({ children }: { children: React.ReactNode }) {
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
  return <FragranceArt key={hue.name} hue={hue} />;
}
