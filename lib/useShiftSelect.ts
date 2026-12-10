import { useCallback, useRef } from "react";

/**
 * Shift + click range selection for a list of tick boxes.
 *
 * A checkbox's onChange doesn't say whether Shift was held, so put
 * `noteClick` on the box's onClick (it fires first), then ask `rangeFor`
 * in the change handler which rows the click covers:
 *
 *   const { noteClick, rangeFor } = useShiftSelect();
 *   <input type="checkbox" onClick={noteClick}
 *          onChange={() => toggleMany(rangeFor(id, visibleIds), !selected.has(id))} />
 *
 * Without Shift (or with no earlier click in this list) that is just the one
 * row. With Shift it is every row from the last one clicked to this one, in
 * the order given, so the caller does to all of them what it does to this one.
 */
export function useShiftSelect() {
  const last = useRef<string | null>(null);
  const shift = useRef(false);

  const noteClick = useCallback((e: { shiftKey: boolean }) => {
    shift.current = e.shiftKey;
  }, []);

  const rangeFor = useCallback((id: string, orderedIds: readonly string[]): string[] => {
    const from = shift.current && last.current != null ? orderedIds.indexOf(last.current) : -1;
    const to = orderedIds.indexOf(id);
    shift.current = false;
    last.current = id;
    if (from < 0 || to < 0) return [id];
    return orderedIds.slice(Math.min(from, to), Math.max(from, to) + 1);
  }, []);

  return { noteClick, rangeFor };
}

/** Add or remove several ids from a Set, returning a new Set. */
export function setMany<T>(prev: ReadonlySet<T>, ids: readonly T[], on: boolean): Set<T> {
  const next = new Set(prev);
  for (const id of ids) {
    if (on) next.add(id);
    else next.delete(id);
  }
  return next;
}

/** What to show on a tick box that supports the Shift range. */
export const SHIFT_SELECT_HINT = "Hold Shift and click another box to select everything in between";
