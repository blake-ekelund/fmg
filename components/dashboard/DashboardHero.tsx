"use client";

import { useEffect, useState } from "react";
import FragranceArt from "./FragranceArt";

/**
 * The header of Blake's dashboard, drawn after the Natural Inspirations gift
 * set boxes: white ground, a serif line, small spaced capitals, and one colour
 * in tints of itself with soft shapes running off the edge. Each fragrance has
 * its own drawing (FragranceArt), which grows into place on load. The colour is a fragrance: the day picks one unless the
 * viewer has picked their own (remembered in this browser).
 *
 * Only Blake's own view uses it (see DashboardPage); its styles are the
 * `.dash-ni` rules in app/globals.css.
 */

export type Hue = { name: string; pale: string; mid: string; deep: string };

/* Colours read off the six boxes. */
export const HUES: Hue[] = [
  { name: "Eucalyptus", pale: "#e3eedd", mid: "#a9c99a", deep: "#3f7a3a" },
  { name: "Lavender", pale: "#ebe5f6", mid: "#bcaadb", deep: "#6e55a3" },
  { name: "Grapefruit", pale: "#fbe3df", mid: "#ee8a7e", deep: "#b8372e" },
  { name: "Sea Salt", pale: "#dff1f9", mid: "#86c9e6", deep: "#1e88b8" },
  { name: "Coconut", pale: "#efe4d8", mid: "#c9ab90", deep: "#8a6a52" },
  { name: "Orange", pale: "#fdecd2", mid: "#f4ac4c", deep: "#d9780f" },
];

const STORE = "fmg.dashboard.fragrance";
/* Fired on a pick, so the header, the page and the shell (FragranceTheme) agree. */
const PICKED_EVENT = "fmg:fragrance";

/** The fragrance in use, and how to pick another (null = back to the day's). */
export function useFragrance(): { hue: Hue; picked: string | null; pick: (name: string | null) => void } {
  const [picked, setPicked] = useState<string | null>(null);
  const [day, setDay] = useState(0);
  // Read after mount: the server doesn't know the browser's day or choice.
  useEffect(() => {
    setDay(new Date().getDay() % HUES.length);
    try {
      setPicked(window.localStorage.getItem(STORE));
    } catch {
      /* private mode: the day's colour is fine */
    }
    const onPicked = (e: Event) => setPicked((e as CustomEvent<string | null>).detail);
    window.addEventListener(PICKED_EVENT, onPicked);
    return () => window.removeEventListener(PICKED_EVENT, onPicked);
  }, []);
  const pick = (name: string | null) => {
    setPicked(name);
    try {
      if (name) window.localStorage.setItem(STORE, name);
      else window.localStorage.removeItem(STORE);
    } catch {
      /* not remembered, still applied */
    }
    window.dispatchEvent(new CustomEvent<string | null>(PICKED_EVENT, { detail: name }));
  };
  return { hue: HUES.find((h) => h.name === picked) ?? HUES[day], picked, pick };
}

/** The colour variables the `.dash-ni` rules read. */
export const hueVars = (hue: Hue) =>
  ({ "--hue-pale": hue.pale, "--hue-mid": hue.mid, "--hue-deep": hue.deep }) as React.CSSProperties;

export default function DashboardHero({
  greeting,
  name,
  date,
  hue,
  picked,
  onPick,
}: {
  greeting: string;
  name?: string | null;
  date: string;
  hue: Hue;
  picked: string | null;
  onPick: (name: string | null) => void;
}) {
  return (
    <header className="dash-ni-hero">
      {/* Keyed on the fragrance, so a new pick grows in afresh. */}
      <FragranceArt key={hue.name} hue={hue} />
      <div className="dash-ni-hero-body">
        <div>
          <p className="dash-ni-eyebrow">{date}</p>
          <h1 className="dash-ni-title">
            {greeting}
            {name ? `, ${name}` : ""}
          </h1>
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
      </div>
    </header>
  );
}
