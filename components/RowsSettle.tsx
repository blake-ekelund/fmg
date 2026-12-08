"use client";

import { useEffect } from "react";

/**
 * Every list in the portal settles in when what it shows changes.
 *
 * When a filter, a search, a sort or a page change swaps the rows of a table
 * (or of a .glass-rows list), the rows come in one after another, so it is
 * plain the list is a new one. Mounted once in the root layout: pages need do
 * nothing. The look is the [data-settle] rule beside .rows-settle in
 * app/globals.css, and it is off under prefers-reduced-motion.
 *
 * How it decides. It watches the page for rows being added and removed, and
 * re-plays the settle on a list when:
 *   • the list has just appeared, or has just been filled from empty
 *     (the first load, after the skeleton);
 *   • several rows were both taken out and put in (a different page, a
 *     re-sort, a different filter);
 *   • a quarter or more of the rows came or went (a filter narrowing or
 *     widening).
 * One row added, removed or replaced (a new task, a deleted line, a row
 * turning into its edit form), or a row opening to show a little detail under
 * it, leaves the list still.
 *
 * To keep a table out of it, put data-no-settle on its <tbody> (or on the
 * list). A list that already carries .rows-settle with a key is left alone.
 */

const LISTS = "tbody, .glass-rows";
const SKIP = "[data-no-settle], [aria-hidden='true'], .rows-settle";
/** Long enough for the last staggered row (330ms delay + 300ms) to land. */
const CLEAR_MS = 700;

export default function RowsSettle() {
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const clearing = new WeakMap<Element, number>();

    function settle(list: Element) {
      if (list.matches(SKIP) || list.closest("[data-no-settle]")) return;
      if (list.childElementCount === 0) return;
      // Taking the mark off and putting it back restarts the animation.
      list.removeAttribute("data-settle");
      void (list as HTMLElement).offsetWidth;
      list.setAttribute("data-settle", "");
      window.clearTimeout(clearing.get(list));
      clearing.set(
        list,
        window.setTimeout(() => list.removeAttribute("data-settle"), CLEAR_MS),
      );
    }

    const observer = new MutationObserver((records) => {
      // What changed in each list during this one update.
      const tally = new Map<Element, { added: number; removed: number }>();
      const fresh = new Set<Element>();

      for (const r of records) {
        const target = r.target as Element;
        const isList = target.nodeType === 1 && target.matches(LISTS);
        if (isList) {
          const t = tally.get(target) ?? { added: 0, removed: 0 };
          for (const n of r.addedNodes) if (n.nodeType === 1) t.added++;
          for (const n of r.removedNodes) if (n.nodeType === 1) t.removed++;
          tally.set(target, t);
          continue;
        }
        // A list that arrived whole (a page opening, the skeleton giving way).
        for (const n of r.addedNodes) {
          if (n.nodeType !== 1) continue;
          const el = n as Element;
          if (el.matches(LISTS)) fresh.add(el);
          else if (el.firstElementChild) el.querySelectorAll(LISTS).forEach((l) => fresh.add(l));
        }
      }

      for (const list of fresh) settle(list);
      for (const [list, t] of tally) {
        if (fresh.has(list) || !list.isConnected) continue;
        const now = list.childElementCount;
        const before = now - t.added + t.removed;
        const changed = t.added + t.removed;
        // Two rows in and two out at the least: one row replaced in place (a
        // row turning into its edit form) is not a new list.
        const swapped = t.added > 0 && t.removed > 0 && changed >= 4;
        const filled = before <= 0 && now > 0;
        const big = changed >= Math.max(3, Math.ceil(Math.max(before, now) / 4));
        if (swapped || filled || big) settle(list);
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  return null;
}
