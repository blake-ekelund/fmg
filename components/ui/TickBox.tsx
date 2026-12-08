"use client";

/**
 * The portal's tick box for picking rows: a soft glass square that fills with
 * the brand colour and draws its tick (rules in app/globals.css under .tick).
 * `some` shows a dash, for a header box when only part of the list is picked.
 * Shift is passed along so a list can pick a range.
 */
export default function TickBox({
  state,
  onToggle,
  label,
  disabled,
}: {
  state: "none" | "some" | "all";
  onToggle: (shift: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(e.shiftKey);
      }}
      className="tick"
    >
      <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {state === "all" ? <path key="tick" pathLength={1} d="M3.5 8.4l3 3 6-6.6" /> : state === "some" ? <path key="dash" pathLength={1} d="M4 8h8" /> : null}
      </svg>
    </button>
  );
}
