"use client";

import { useEffect, useRef } from "react";

/**
 * Eases a block back in whenever what it shows is swapped for something else
 * (another view, another filter): it fades up from just below. Give it a `key`
 * that changes with the swap and put the returned ref on the block.
 *
 * Nothing is remounted, so typing, scroll and open rows are kept. It does not
 * play on first load, or for people who ask for reduced motion.
 */
export function useSwapIn<T extends HTMLElement = HTMLDivElement>(key: string) {
  const ref = useRef<T>(null);
  const last = useRef(key);

  useEffect(() => {
    if (last.current === key) return;
    last.current = key;
    const el = ref.current;
    if (!el || typeof el.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const run = el.animate(
      [
        { opacity: 0, transform: "translateY(10px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: 340, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    );
    return () => run.cancel();
  }, [key]);

  return ref;
}
