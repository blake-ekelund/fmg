/**
 * The artwork in the dashboard header, one drawing per fragrance, after the
 * Natural Inspirations gift set boxes:
 *
 *   Eucalyptus   broad pointed leaves and a sprig
 *   Lavender     flower spikes, buds up each stem
 *   Grapefruit   a fan of sharp fronds
 *   Sea Salt     branching coral
 *   Coconut      a palm leaf in fine line
 *   Orange       a citrus slice and a scatter of dots
 *
 * Every shape carries a class the `.dash-ni-hero` rules animate: `ni-wash` and
 * `ni-leaf` grow from their own edge, `ni-line` is drawn (needs pathLength 1).
 * Drawn on a 1200 × 200 canvas that keeps its right edge.
 */

import type { ReactNode } from "react";
import type { Hue } from "./DashboardHero";

const delay = (ms: number) => ({ animationDelay: `${ms}ms` });
const r = (n: number) => Math.round(n * 10) / 10;

/** A pointed leaf from a base point: `angle` in degrees off straight up. */
function blade(bx: number, by: number, angle: number, length: number, width: number): string {
  const a = (angle * Math.PI) / 180;
  const tx = bx + length * Math.sin(a);
  const ty = by - length * Math.cos(a);
  const mx = (bx + tx) / 2;
  const my = (by + ty) / 2;
  const px = Math.cos(a) * width;
  const py = Math.sin(a) * width;
  return `M${r(bx)} ${r(by)} Q${r(mx + px)} ${r(my + py)} ${r(tx)} ${r(ty)} Q${r(mx - px)} ${r(my - py)} ${r(bx)} ${r(by)} Z`;
}

type Curve = [number, number, number, number, number, number];
const curvePath = ([x0, y0, cx, cy, x1, y1]: Curve) => `M${x0} ${y0} Q${cx} ${cy} ${x1} ${y1}`;
/** A point on the curve and the direction it is heading, in degrees off straight up. */
function along([x0, y0, cx, cy, x1, y1]: Curve, t: number) {
  const u = 1 - t;
  const dx = 2 * u * (cx - x0) + 2 * t * (x1 - cx);
  const dy = 2 * u * (cy - y0) + 2 * t * (y1 - cy);
  return { x: u * u * x0 + 2 * u * t * cx + t * t * x1, y: u * u * y0 + 2 * u * t * cy + t * t * y1, heading: (Math.atan2(dx, -dy) * 180) / Math.PI };
}

function Line({ d, color, at, width = 1.5, opacity = 0.75 }: { d: string; color: string; at: number; width?: number; opacity?: number }) {
  return <path className="ni-line" style={delay(at)} pathLength={1} d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeOpacity={opacity} />;
}

function Leaf({ d, color, at, opacity = 1 }: { d: string; color: string; at: number; opacity?: number }) {
  return <path className="ni-leaf" style={delay(at)} d={d} fill={color} fillOpacity={opacity} />;
}

/* ── One drawing each ─────────────────────────────────────────────────── */

function eucalyptus(h: Hue): ReactNode {
  return (
    <>
      <Leaf at={600} color={h.deep} d="M1085 200 C1090 150 1120 125 1150 92 C1152 140 1138 172 1120 200 Z" />
      <Leaf at={740} color={h.deep} opacity={0.6} d="M1030 200 C1040 165 1066 148 1088 128 C1088 162 1076 184 1062 200 Z" />
      <Leaf at={860} color={h.mid} d="M1150 200 C1158 176 1176 166 1192 150 C1192 176 1184 190 1176 200 Z" />
      <Leaf at={520} color={h.deep} opacity={0.85} d={blade(1010, 0, 158, 70, 20)} />
      <Line at={700} color={h.deep} d="M905 150 C930 110 975 105 990 70" />
      <Line at={1150} color={h.deep} d="M948 118 C940 100 946 88 958 78" />
      <Line at={1300} color={h.deep} d="M968 104 C984 100 996 106 1004 116" />
    </>
  );
}

function lavender(h: Hue): ReactNode {
  const stems: Curve[] = [
    [1040, 200, 1046, 130, 1070, 62],
    [1100, 200, 1104, 120, 1094, 40],
    [1150, 200, 1160, 140, 1182, 78],
  ];
  return (
    <>
      {stems.map((s, i) => (
        <g key={i}>
          <Line at={560 + i * 140} color={h.deep} width={1.6} opacity={0.85} d={curvePath(s)} />
          {/* Buds up the top two thirds, alternating sides, smaller toward the tip. */}
          {Array.from({ length: 9 }, (_, k) => {
            const t = 0.36 + k * 0.075;
            const p = along(s, t);
            const side = k % 2 ? 1 : -1;
            return (
              <Leaf
                key={k}
                at={900 + i * 140 + k * 55}
                color={k % 3 === 0 ? h.mid : h.deep}
                opacity={k % 3 === 0 ? 1 : 0.85}
                d={blade(p.x, p.y, p.heading + side * 42, 17 - k * 0.9, 5.5 - k * 0.3)}
              />
            );
          })}
        </g>
      ))}
    </>
  );
}

function grapefruit(h: Hue): ReactNode {
  const fan = [-64, -46, -28, -10, 8, 26, 44];
  return (
    <>
      {fan.map((angle, i) => (
        <Leaf key={i} at={560 + i * 70} color={i % 2 ? h.mid : h.deep} opacity={i % 2 ? 0.95 : 0.9} d={blade(1100, 214, angle, 150 - Math.abs(angle) * 0.7, 9)} />
      ))}
      {[-34, -6, 22].map((angle, i) => (
        <Leaf key={`b${i}`} at={980 + i * 80} color={h.deep} opacity={0.55} d={blade(960, 210, angle, 84, 6)} />
      ))}
      <Leaf at={500} color={h.deep} opacity={0.8} d={blade(1196, 0, 200, 96, 12)} />
      <Leaf at={580} color={h.mid} d={blade(1160, 0, 190, 70, 9)} />
    </>
  );
}

function seaSalt(h: Hue): ReactNode {
  const coral = (x: number, scale: number, color: string, at: number, width: number) => {
    const p = (dx: number, y: number) => `${r(x + dx * scale)} ${r(200 - (200 - y) * scale)}`;
    const branches = [
      `M${p(0, 200)} C${p(2, 160)} ${p(-10, 128)} ${p(4, 86)}`,
      `M${p(-2, 152)} C${p(-22, 142)} ${p(-34, 124)} ${p(-36, 98)}`,
      `M${p(-1, 132)} C${p(20, 122)} ${p(32, 106)} ${p(34, 82)}`,
      `M${p(-24, 132)} C${p(-40, 126)} ${p(-50, 116)} ${p(-56, 102)}`,
      `M${p(22, 116)} C${p(38, 112)} ${p(48, 102)} ${p(54, 90)}`,
      `M${p(-33, 112)} C${p(-28, 100)} ${p(-22, 92)} ${p(-14, 86)}`,
      `M${p(2, 104)} C${p(-8, 92)} ${p(-10, 80)} ${p(-6, 66)}`,
    ];
    return branches.map((d, i) => <Line key={`${x}-${i}`} at={at + i * 110} color={color} width={width} opacity={1} d={d} />);
  };
  return (
    <>
      {coral(1090, 1, h.deep, 520, 7)}
      {coral(1000, 0.62, h.mid, 760, 6)}
      {coral(1166, 0.5, h.mid, 900, 5)}
    </>
  );
}

function coconut(h: Hue): ReactNode {
  const rib: Curve = [990, 206, 1070, 150, 1186, 58];
  return (
    <>
      <Line at={520} color={h.deep} width={1.8} opacity={0.9} d={curvePath(rib)} />
      {/* Fine fronds off the rib, both sides, shortening toward the tip. */}
      {Array.from({ length: 13 }, (_, k) => {
        const p = along(rib, 0.12 + k * 0.066);
        const len = 62 - k * 3.4;
        return [-1, 1].map((side) => {
          const a = ((p.heading + side * 58) * Math.PI) / 180;
          const bend = ((p.heading + side * 30) * Math.PI) / 180;
          const d = `M${r(p.x)} ${r(p.y)} Q${r(p.x + Math.sin(bend) * len * 0.6)} ${r(p.y - Math.cos(bend) * len * 0.6)} ${r(p.x + Math.sin(a) * len)} ${r(p.y - Math.cos(a) * len)}`;
          return <Line key={`${k}${side}`} at={760 + k * 60} color={h.deep} width={1.2} opacity={0.7} d={d} />;
        });
      })}
      {/* The stripes from the top corner of the box. */}
      {[0, 1, 2, 3].map((i) => (
        <Line key={`s${i}`} at={420 + i * 90} color={h.deep} width={3} opacity={0.5} d={`M${1010 + i * 16} 0 L${1010 + i * 16} ${40 - i * 4}`} />
      ))}
    </>
  );
}

function orange(h: Hue): ReactNode {
  const cx = 1100;
  const cy = 196;
  const dots: [number, number, number][] = [
    [930, 176, 5], [952, 158, 3.5], [968, 184, 6], [990, 166, 4], [1004, 188, 3], [912, 190, 3.5], [944, 192, 3], [982, 146, 2.5],
  ];
  return (
    <>
      <circle className="ni-leaf" style={delay(520)} cx={cx} cy={cy} r={92} fill={h.deep} />
      <circle className="ni-leaf" style={delay(640)} cx={cx} cy={cy} r={80} fill={h.pale} />
      {/* Segments: wedges with a gap between, like the slice on the box. */}
      {[-75, -45, -15, 15, 45, 75].map((angle, i) => (
        <Leaf key={i} at={820 + i * 70} color={h.mid} d={blade(cx, cy - 10, angle, 62, 15)} />
      ))}
      {dots.map(([x, y, rad], i) => (
        <circle key={`d${i}`} className="ni-leaf" style={delay(1000 + i * 60)} cx={x} cy={y} r={rad} fill={i % 2 ? h.mid : h.deep} />
      ))}
    </>
  );
}

const DRAWINGS: Record<string, (h: Hue) => ReactNode> = {
  Eucalyptus: eucalyptus,
  Lavender: lavender,
  Grapefruit: grapefruit,
  "Sea Salt": seaSalt,
  Coconut: coconut,
  Orange: orange,
};

export default function FragranceArt({ hue }: { hue: Hue }) {
  return (
    <svg viewBox="0 0 1200 200" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
      {/* Soft shapes shared by every box: upper right, and a wash low on the left. */}
      <path className="ni-wash" style={delay(0)} d="M700 0 C760 70 880 30 950 95 C1020 160 1120 120 1200 170 L1200 0 Z" fill={hue.pale} />
      <path className="ni-wash" style={delay(180)} d="M880 0 C940 50 1040 20 1200 90 L1200 0 Z" fill={hue.mid} fillOpacity="0.6" />
      <path className="ni-wash ni-wash-low" style={delay(260)} d="M0 200 C70 140 170 185 250 160 C320 138 360 200 360 200 Z" fill={hue.pale} />
      {(DRAWINGS[hue.name] ?? eucalyptus)(hue)}
    </svg>
  );
}
