"use client";

import { useEffect, useState } from "react";

/**
 * The header of Blake's dashboard, drawn after the Natural Inspirations gift
 * set boxes: white ground, a serif line, small spaced capitals, and one colour
 * in tints of itself with soft shapes running off the edge. The artwork grows
 * into place on load. The colour is a fragrance: the day picks one unless the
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
  }, []);
  const pick = (name: string | null) => {
    setPicked(name);
    try {
      if (name) window.localStorage.setItem(STORE, name);
      else window.localStorage.removeItem(STORE);
    } catch {
      /* not remembered, still applied */
    }
  };
  return { hue: HUES.find((h) => h.name === picked) ?? HUES[day], picked, pick };
}

/** The colour variables the `.dash-ni` rules read. */
export const hueVars = (hue: Hue) =>
  ({ "--hue-pale": hue.pale, "--hue-mid": hue.mid, "--hue-deep": hue.deep }) as React.CSSProperties;

const delay = (ms: number) => ({ animationDelay: `${ms}ms` });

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
      <svg key={hue.name} viewBox="0 0 1200 200" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
        {/* Soft shapes, upper right */}
        <path className="ni-wash" style={delay(0)} d="M700 0 C760 70 880 30 950 95 C1020 160 1120 120 1200 170 L1200 0 Z" fill={hue.pale} />
        <path className="ni-wash" style={delay(180)} d="M880 0 C940 50 1040 20 1200 90 L1200 0 Z" fill={hue.mid} fillOpacity="0.75" />
        <path className="ni-wash" style={delay(340)} d="M1040 0 C1090 26 1150 18 1200 44 L1200 0 Z" fill={hue.deep} fillOpacity="0.9" />
        {/* A wash along the bottom left */}
        <path className="ni-wash ni-wash-low" style={delay(260)} d="M0 200 C70 140 170 185 250 160 C320 138 360 200 360 200 Z" fill={hue.pale} />
        {/* Leaves, lower right */}
        <path className="ni-leaf" style={delay(620)} d="M1085 200 C1090 150 1120 125 1150 92 C1152 140 1138 172 1120 200 Z" fill={hue.deep} />
        <path className="ni-leaf" style={delay(760)} d="M1030 200 C1040 165 1066 148 1088 128 C1088 162 1076 184 1062 200 Z" fill={hue.deep} fillOpacity="0.6" />
        <path className="ni-leaf" style={delay(880)} d="M1150 200 C1158 176 1176 166 1192 150 C1192 176 1184 190 1176 200 Z" fill={hue.mid} />
        {/* A line drawing over the shapes: stem first, then its two shoots */}
        <path className="ni-line" style={delay(700)} pathLength={1} d="M905 150 C930 110 975 105 990 70" fill="none" stroke={hue.deep} strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.7" />
        <path className="ni-line" style={delay(1150)} pathLength={1} d="M948 118 C940 100 946 88 958 78" fill="none" stroke={hue.deep} strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.7" />
        <path className="ni-line" style={delay(1300)} pathLength={1} d="M968 104 C984 100 996 106 1004 116" fill="none" stroke={hue.deep} strokeWidth="1.5" strokeLinecap="round" strokeOpacity="0.7" />
      </svg>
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
