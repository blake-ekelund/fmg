/**
 * The dashboard has one view per person, each built around what that person
 * owns. Everyone sees only their own (Blake's rule, 2026-12-03). Blake alone
 * gets a switcher across all four, and when he opens someone else's he sees it
 * with THEIR permissions (the overview endpoint answers as their role), so he
 * sees exactly what they see.
 *
 * Staff with no view of their own (e.g. Liz) get the view that fits their
 * role, with no switcher.
 */

export type DashboardPerson = "julie" | "brooke" | "blake" | "karen";

export const PEOPLE: {
  key: DashboardPerson;
  name: string;
  job: string;
  owns: string;
  /** Their role, used when their own profile can't be read. */
  access: string;
}[] = [
  { key: "julie", name: "Julie", job: "CEO", owns: "The whole business: what needs her, and who's carrying what.", access: "owner" },
  { key: "brooke", name: "Brooke", job: "Creative", owns: "Photography, catalogs, website imagery, emails and branding.", access: "admin" },
  { key: "blake", name: "Blake", job: "Operations", owns: "Everything running smoothly: every number and queue in one place.", access: "owner" },
  { key: "karen", name: "Karen", job: "Customer care", owns: "Customer service, order entry and rep support.", access: "operations" },
];

/** Profiles that get the switcher: Blake's. */
const SWITCHER_PROFILE_IDS = new Set(["6ac302b8-72e2-4595-a960-8b3d429c5266"]);

export function canSwitchDashboards(profileId: string | null | undefined): boolean {
  return !!profileId && SWITCHER_PROFILE_IDS.has(profileId);
}

type Viewer = { id?: string | null; first_name?: string | null; access?: string | null } | null | undefined;

/** The person whose view this is, by first name, if they have one. */
export function ownPerson(firstName: string | null | undefined): DashboardPerson | null {
  const name = (firstName ?? "").trim().toLowerCase();
  return PEOPLE.find((p) => p.name.toLowerCase() === name)?.key ?? null;
}

/** The view for staff without one of their own, by role. */
export function roleView(role: string | null | undefined): DashboardPerson {
  if (role === "owner") return "julie";
  if (role === "marketing") return "brooke";
  if (role === "operations" || role === "sales") return "karen";
  return "blake";
}

/** Where someone lands: their own view, else the one for their role. */
export function homePerson(viewer: Viewer): DashboardPerson {
  return ownPerson(viewer?.first_name) ?? roleView(viewer?.access);
}

/** The views someone may open: all four for the switcher, else only theirs. */
export function visiblePeople(viewer: Viewer): DashboardPerson[] {
  return canSwitchDashboards(viewer?.id) ? PEOPLE.map((p) => p.key) : [homePerson(viewer)];
}

/** A remembered view, if they may still open it; else their own. */
export function pickPerson(stored: string | null, viewer: Viewer): DashboardPerson {
  if (stored && (visiblePeople(viewer) as string[]).includes(stored)) return stored as DashboardPerson;
  return homePerson(viewer);
}

/** The other person being looked at, or null when it's the viewer's own view. */
export function viewingAs(view: DashboardPerson, viewer: Viewer): DashboardPerson | null {
  return canSwitchDashboards(viewer?.id) && view !== homePerson(viewer) ? view : null;
}

export function isDashboardPerson(v: unknown): v is DashboardPerson {
  return PEOPLE.some((p) => p.key === v);
}
