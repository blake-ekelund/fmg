"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/**
 * The page area of the shell. Each time the route changes, the new page fades
 * and rises into place (the .page-enter rule in app/globals.css), so moving
 * around the portal reads as one continuous place instead of a hard cut.
 *
 * The animation is restarted on the same element; the page is never remounted,
 * so anything a layout keeps between its pages (tabs, filters) is untouched.
 */
export default function PageMain({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const ref = useRef<HTMLElement>(null);
  const first = useRef(true);

  useEffect(() => {
    // The first page already carries the class from the markup.
    if (first.current) {
      first.current = false;
      return;
    }
    const el = ref.current;
    if (!el) return;
    el.classList.remove("page-enter");
    void el.offsetWidth; // let the browser see it gone, so adding it back replays
    el.classList.add("page-enter");
  }, [pathname]);

  return (
    <main ref={ref} data-fmg-app="" className="page-enter flex-1 pb-10 has-[.app-full-height]:pb-0">
      {children}
    </main>
  );
}
