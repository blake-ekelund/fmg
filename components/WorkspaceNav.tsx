"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { getNavForRole, type NavSection } from "./navConfig";
import type { UserRole } from "./UserContext";

// The shell has already checked the signed-in account and any dashboard preview.
// Reuse those exact inputs for in-page links, including restricted payments.
const Navigation = createContext<NavSection[]>([]);

export function WorkspaceNav({ role, payments, children }: {
  role: UserRole; payments: boolean; children: ReactNode;
}) {
  const sections = useMemo(() => getNavForRole(role, payments), [role, payments]);
  return <Navigation.Provider value={sections}>{children}</Navigation.Provider>;
}

export const useWorkspaceNav = () => useContext(Navigation);
