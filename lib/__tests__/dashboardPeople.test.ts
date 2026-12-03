import { describe, expect, it } from "vitest";
import { homePerson, pickPerson, viewingAs, visiblePeople } from "@/lib/dashboardPeople";

const blake = { id: "6ac302b8-72e2-4595-a960-8b3d429c5266", first_name: "Blake", access: "owner" };
const julie = { id: "9cd4e0ad-ae24-451b-9bbf-332b4e4dfad5", first_name: "Julie", access: "owner" };
const brooke = { id: "b", first_name: "Brooke", access: "admin" };
const karen = { id: "k", first_name: "Karen", access: "operations" };
const liz = { id: "l", first_name: "Liz", access: "admin" };

describe("dashboard views per person", () => {
  it("everyone but Blake sees only their own view", () => {
    expect(visiblePeople(julie)).toEqual(["julie"]);
    expect(visiblePeople(brooke)).toEqual(["brooke"]);
    expect(visiblePeople(karen)).toEqual(["karen"]);
    expect(visiblePeople(blake)).toEqual(["julie", "brooke", "blake", "karen"]);
  });

  it("staff without a view of their own get the one for their role", () => {
    expect(homePerson(liz)).toBe("blake");
    expect(homePerson({ first_name: "Sam", access: "marketing" })).toBe("brooke");
    expect(homePerson({ first_name: "Pat", access: "sales" })).toBe("karen");
    expect(homePerson({ first_name: "Ann", access: "owner" })).toBe("julie");
  });

  it("a remembered view only sticks if they may open it", () => {
    expect(pickPerson("karen", blake)).toBe("karen");
    expect(pickPerson("karen", julie)).toBe("julie");
    expect(pickPerson(null, blake)).toBe("blake");
  });

  it("Blake looking at someone else's view is 'viewing as' them; his own isn't", () => {
    expect(viewingAs("karen", blake)).toBe("karen");
    expect(viewingAs("blake", blake)).toBeNull();
    expect(viewingAs("julie", julie)).toBeNull();
  });
});
