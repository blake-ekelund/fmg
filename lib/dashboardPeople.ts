/**
 * The dashboard has one tab per person, each built around what that person
 * owns. Owners and admins can look at every tab (Julie delegates, so she needs
 * to see what the others see); anyone else gets only the tab for their job.
 */

export type DashboardPerson = "julie" | "brooke" | "blake" | "karen";

export const PEOPLE: { key: DashboardPerson; name: string; job: string; owns: string }[] = [
  { key: "julie", name: "Julie", job: "CEO", owns: "The whole business: what needs her, and who's carrying what." },
  { key: "brooke", name: "Brooke", job: "Creative", owns: "Photography, catalogs, website imagery, emails and branding." },
  { key: "blake", name: "Blake", job: "Operations", owns: "Everything running smoothly: every number and queue in one place." },
  { key: "karen", name: "Karen", job: "Customer care", owns: "Customer service, order entry and rep support." },
];

const SEES_ALL = new Set(["owner", "admin", "user"]);

/** Which tabs this person may open. */
export function visiblePeople(role: string | null | undefined): DashboardPerson[] {
  if (role && SEES_ALL.has(role)) return PEOPLE.map((p) => p.key);
  if (role === "marketing") return ["brooke"];
  if (role === "operations" || role === "sales") return ["karen"];
  return [];
}

/** The tab someone lands on: their own if they have one, else by job. */
export function defaultPerson(firstName: string | null | undefined, role: string | null | undefined): DashboardPerson {
  const allowed = visiblePeople(role);
  const own = PEOPLE.find((p) => p.name.toLowerCase() === (firstName ?? "").trim().toLowerCase());
  if (own && allowed.includes(own.key)) return own.key;
  if (role === "owner") return "julie";
  return allowed[0] ?? "julie";
}

/** A remembered tab, if it's still one they may open. */
export function pickPerson(
  stored: string | null,
  firstName: string | null | undefined,
  role: string | null | undefined,
): DashboardPerson {
  const allowed = visiblePeople(role);
  if (stored && (allowed as string[]).includes(stored)) return stored as DashboardPerson;
  return defaultPerson(firstName, role);
}
