/**
 * Download, drawn in parts so it can play a little story on hover inside a
 * .glass-btn: the arrow winds up and drops into the tray, the tray catches it,
 * a green tick draws itself, then a fresh arrow falls back into place
 * (rules in app/globals.css under .icon-download).
 */
export default function DownloadIcon({ size = 15, className = "" }: { size?: number; className?: string }) {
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
      className={`icon-download ${className}`}
      style={{ overflow: "visible" }}
    >
      <path className="dl-tray" d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <g className="dl-arrow">
        <path d="M12 15V3" />
        <path d="m7 10 5 5 5-5" />
      </g>
      <path className="dl-check" d="M7 9.5l3.6 3.6L17.5 5.5" pathLength={1} stroke="#16a34a" strokeWidth={2.4} />
    </svg>
  );
}
