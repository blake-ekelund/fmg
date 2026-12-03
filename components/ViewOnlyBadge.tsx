"use client";

import { createContext, type ReactNode } from "react";
import { Eye } from "lucide-react";
import { useUser } from "@/components/UserContext";
import { canEditCatalog, CATALOG_READ_ONLY_MESSAGE } from "@/lib/catalogAccess";

/** Can the person using the app change the catalog? (lib/catalogAccess.ts) */
export function useCanEditCatalog(): boolean {
  const { profile, loading } = useUser();
  // While the profile loads, show nothing editable rather than flash it.
  if (loading) return false;
  return canEditCatalog(profile?.access);
}

/** True inside <ReadOnlyFields on>: fields that aren't native inputs (rich text) read it. */
export const ReadOnlyFieldsContext = createContext(false);

/**
 * Makes everything inside view-only: a disabled <fieldset> stops every native
 * input, select and button, and the context covers rich-text boxes. Put
 * navigation (tabs, back links) outside it.
 */
export function ReadOnlyFields({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <ReadOnlyFieldsContext.Provider value={on}>
      <fieldset disabled={on} className="contents">
        {children}
      </fieldset>
    </ReadOnlyFieldsContext.Provider>
  );
}

/** A small "View only" pill for catalog pages, shown to roles that can't edit. */
export default function ViewOnlyBadge({ note }: { note?: string }) {
  const { profile, loading } = useUser();
  if (loading || canEditCatalog(profile?.access)) return null;
  return (
    <span
      title={note ?? CATALOG_READ_ONLY_MESSAGE}
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-600"
    >
      <Eye size={12} /> {note ? note : "View only"}
    </span>
  );
}
