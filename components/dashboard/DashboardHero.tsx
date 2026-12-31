"use client";

import { useSyncExternalStore } from "react";
import FragranceArt from "./FragranceArt";

/**
 * The header of the dashboard, drawn after the Natural Inspirations gift
 * set boxes: white ground, a serif line, small spaced capitals, and one colour
 * in tints of itself with soft shapes running off the edge. Each fragrance has
 * its own drawing (FragranceArt), which grows into place on load. The colour is a fragrance: the day picks one unless the
 * viewer has picked their own (remembered in this browser).
 *
 * Every dashboard view uses it (see DashboardPage); its styles are the
 * `.dash-ni` rules in app/globals.css.
 */

export type Hue = { name: string; pale: string; mid: string; deep: string };

/* Colours read off the six boxes. */
export const HUES: Hue[] = [
  { name: "Eucalyptus", pale: "#e3eedd", mid: "#a9c99a", deep: "#3f7a3a" },
  { name: "Lavender", pale: "#ebe5f6", mid: "#bcaadb", deep: "#6e55a3" },
  { name: "Grapefruit", pale: "#fbe3df", mid: "#ee8a7e", deep: "#b8372e" },
  { name: "Sea Salt", pale: "#d9f0f9", mid: "#5cc8e6", deep: "#1b8fc4" },
  { name: "Coconut", pale: "#efe4d8", mid: "#c9ab90", deep: "#8a6a52" },
  { name: "Orange", pale: "#fdecd2", mid: "#f4ac4c", deep: "#d9780f" },
];

const STORE = "fmg.dashboard.fragrance";
/* Fired on a pick, so the header, the page and the shell (FragranceTheme) agree. */
const PICKED_EVENT = "fmg:fragrance";

const readPicked = () => {
  try {
    return window.localStorage.getItem(STORE);
  } catch {
    return null; // private mode: the day's colour is fine
  }
};
const onPickedChange = (changed: () => void) => {
  window.addEventListener(PICKED_EVENT, changed);
  window.addEventListener("storage", changed);
  return () => {
    window.removeEventListener(PICKED_EVENT, changed);
    window.removeEventListener("storage", changed);
  };
};
// Keep a workspace left open overnight in sync, even if the device slept
// through local midnight. Advance by a calendar day so DST stays correct.
function onDayChange(changed: () => void) {
  let timer: number;
  function schedule() {
    window.clearTimeout(timer);
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    timer = window.setTimeout(refresh, next.getTime() - now.getTime() + 100);
  }
  function refresh() {
    changed();
    schedule();
  }
  schedule();
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("pageshow", refresh);
  return () => {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", refresh);
    window.removeEventListener("pageshow", refresh);
  };
}

/** The fragrance in use, and how to pick another (null = back to the day's). */
export function useFragrance(): { hue: Hue; picked: string | null; pick: (name: string | null) => void } {
  // Both come from the browser, which the server can't know: it renders the
  // first fragrance and the browser corrects it on arrival.
  const picked = useSyncExternalStore(onPickedChange, readPicked, () => null);
  const day = useSyncExternalStore(onDayChange, () => new Date().getDay() % HUES.length, () => 0);
  const pick = (name: string | null) => {
    try {
      if (name) window.localStorage.setItem(STORE, name);
      else window.localStorage.removeItem(STORE);
    } catch {
      /* can't be remembered here */
    }
    window.dispatchEvent(new Event(PICKED_EVENT));
  };
  return { hue: HUES.find((h) => h.name === picked) ?? HUES[day], picked, pick };
}

/** The colour variables the `.dash-ni` rules read. */
export const hueVars = (hue: Hue) =>
  ({ "--hue-pale": hue.pale, "--hue-mid": hue.mid, "--hue-deep": hue.deep }) as React.CSSProperties;

/** Shared illustrated panel. Only the art remounts when the fragrance changes,
 * so a brief in progress keeps its text, selection and focus. */
export function FragranceHero({ hue, className = "", children }: {
  hue: Hue;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <header className={`dash-ni-hero ${className}`.trim()}>
      <FragranceArt key={hue.name} hue={hue} />
      <div className="dash-ni-hero-body">{children}</div>
    </header>
  );
}

export default function DashboardHero({
  greeting,
  name,
  date,
  hue,
  picked,
  onPick,
  children,
}: {
  greeting: string;
  name?: string | null;
  date: string;
  hue: Hue;
  picked: string | null;
  onPick: (name: string | null) => void;
  /** Goes under the greeting, inside the same card (the Sage question box). */
  children?: React.ReactNode;
}) {
  return (
    <FragranceHero hue={hue}>
      {/* The date and the fragrance chips share a line, to keep the card short. */}
      <div className="dash-ni-hero-top">
        <p className="dash-ni-eyebrow">{date}</p>
        <div className="dash-ni-swatches" role="group" aria-label="Dashboard fragrance">
          {HUES.map((h) => (
            <button
              key={h.name}
              type="button"
              title={h.name}
              aria-label={h.name}
              aria-pressed={hue.name === h.name}
              onClick={() => onPick(h.name)}
              style={{ background: h.mid }}
            />
          ))}
          {picked ? (
            <button type="button" className="dash-ni-swatch-reset" onClick={() => onPick(null)}>
              Change daily
            </button>
          ) : (
            <span className="dash-ni-swatch-note">{hue.name} · changes daily</span>
          )}
        </div>
      </div>
      <h1 className="dash-ni-title">
        {greeting}
        {name ? `, ${name}` : ""}
      </h1>
      {children}
    </FragranceHero>
  );
}
