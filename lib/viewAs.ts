"use client";

import { useSyncExternalStore } from "react";
import { isDashboardPerson, type DashboardPerson } from "@/lib/dashboardPeople";

/**
 * "View as" for Blake's dashboard switcher. While it's set, the whole app
 * (sidebar, menus, which pages open, the cards on them) uses that person's
 * role; see UserContext. Kept for this browser tab only (sessionStorage), so a
 * new tab or a restart is always your own view. Data from the server is still
 * fetched as you, except the dashboard overview, which answers as them.
 */

const KEY = "fmg.viewAs";
const EVENT = "fmg-view-as";

function read(): DashboardPerson | null {
  try {
    const v = sessionStorage.getItem(KEY);
    return isDashboardPerson(v) ? v : null;
  } catch {
    return null;
  }
}

export function setViewAs(person: DashboardPerson | null) {
  try {
    if (person) sessionStorage.setItem(KEY, person);
    else sessionStorage.removeItem(KEY);
  } catch {
    /* private mode: stays your own view */
  }
  window.dispatchEvent(new Event(EVENT));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** Who the app is being viewed as, or null. Only meaningful for Blake. */
export function useViewAs(): DashboardPerson | null {
  return useSyncExternalStore(subscribe, read, () => null);
}
