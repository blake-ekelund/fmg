/**
 * The header of Blake's dashboard, drawn after the Natural Inspirations gift
 * set boxes: white ground, a black square mark, a serif line, small spaced
 * capitals, and one colour in tints of itself with soft shapes running off the
 * edge. The colour changes with the day, the way each scent has its own box.
 *
 * Only Blake's own view uses it (see DashboardPage); its card styles are the
 * `.dash-ni` rules in app/globals.css.
 */

type Hue = { name: string; pale: string; mid: string; deep: string };

/* Sunday → Saturday. Colours read off the six boxes. */
const HUES: Hue[] = [
  { name: "Coconut", pale: "#efe4d8", mid: "#c9ab90", deep: "#8a6a52" },
  { name: "Eucalyptus", pale: "#e3eedd", mid: "#a9c99a", deep: "#3f7a3a" },
  { name: "Lavender", pale: "#ebe5f6", mid: "#bcaadb", deep: "#6e55a3" },
  { name: "Grapefruit", pale: "#fbe3df", mid: "#ee8a7e", deep: "#b8372e" },
  { name: "Sea Salt", pale: "#dff1f9", mid: "#86c9e6", deep: "#1e88b8" },
  { name: "Orange", pale: "#fdecd2", mid: "#f4ac4c", deep: "#d9780f" },
  { name: "Eucalyptus", pale: "#e3eedd", mid: "#a9c99a", deep: "#3f7a3a" },
];

export default function DashboardHero({ greeting, name, date }: { greeting: string; name?: string | null; date: string }) {
  const hue = HUES[new Date().getDay()];
  return (
    <header className="dash-ni-hero" style={{ ["--hue-deep" as string]: hue.deep }}>
      <svg viewBox="0 0 1200 200" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
        {/* Soft shapes, upper right */}
        <path d="M700 0 C760 70 880 30 950 95 C1020 160 1120 120 1200 170 L1200 0 Z" fill={hue.pale} />
        <path d="M880 0 C940 50 1040 20 1200 90 L1200 0 Z" fill={hue.mid} opacity="0.75" />
        <path d="M1040 0 C1090 26 1150 18 1200 44 L1200 0 Z" fill={hue.deep} opacity="0.9" />
        {/* A wash along the bottom left */}
        <path d="M0 200 C70 140 170 185 250 160 C320 138 360 200 360 200 Z" fill={hue.pale} />
        {/* Leaves, lower right */}
        <path d="M1085 200 C1090 150 1120 125 1150 92 C1152 140 1138 172 1120 200 Z" fill={hue.deep} />
        <path d="M1030 200 C1040 165 1066 148 1088 128 C1088 162 1076 184 1062 200 Z" fill={hue.deep} opacity="0.6" />
        <path d="M1150 200 C1158 176 1176 166 1192 150 C1192 176 1184 190 1176 200 Z" fill={hue.mid} />
        {/* A line drawing over the shapes */}
        <path d="M905 150 C930 110 975 105 990 70 M948 118 C940 100 946 88 958 78 M968 104 C984 100 996 106 1004 116" fill="none" stroke={hue.deep} strokeWidth="1.5" strokeLinecap="round" opacity="0.7" />
      </svg>
      <div className="dash-ni-hero-body">
        <span className="dash-ni-mark" aria-hidden="true">FMG</span>
        <div>
          <p className="dash-ni-eyebrow">{date}</p>
          <h1 className="dash-ni-title">
            {greeting}
            {name ? `, ${name}` : ""}
          </h1>
        </div>
      </div>
    </header>
  );
}
