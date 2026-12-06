/**
 * Three sliders, drawn so each knob can move on its own. Inside a .glass-btn
 * the knobs slide back and forth on hover, as if the filters were being set
 * (rules in app/globals.css under .icon-sliders).
 */
export default function SlidersIcon({ size = 15, className = "" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`icon-sliders ${className}`}
    >
      {/* Tracks */}
      <line x1="3" x2="21" y1="5" y2="5" opacity={0.45} />
      <line x1="3" x2="21" y1="12" y2="12" opacity={0.45} />
      <line x1="3" x2="21" y1="19" y2="19" opacity={0.45} />
      {/* Knobs */}
      <circle className="knob knob-1" cx="15" cy="5" r="2.6" fill="currentColor" stroke="none" />
      <circle className="knob knob-2" cx="8" cy="12" r="2.6" fill="currentColor" stroke="none" />
      <circle className="knob knob-3" cx="16" cy="19" r="2.6" fill="currentColor" stroke="none" />
    </svg>
  );
}
