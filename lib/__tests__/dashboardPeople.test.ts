import { describe, expect, it } from "vitest";
import { defaultPerson, pickPerson, visiblePeople } from "@/lib/dashboardPeople";

describe("dashboard tabs per person", () => {
  it("owners and admins see every tab; others see their own", () => {
    expect(visiblePeople("owner")).toEqual(["julie", "brooke", "blake", "karen"]);
    expect(visiblePeople("admin")).toHaveLength(4);
    expect(visiblePeople("marketing")).toEqual(["brooke"]);
    expect(visiblePeople("operations")).toEqual(["karen"]);
    expect(visiblePeople("rep")).toEqual([]);
  });

  it("each person lands on their own tab", () => {
    expect(defaultPerson("Julie", "owner")).toBe("julie");
    expect(defaultPerson("Blake", "owner")).toBe("blake");
    expect(defaultPerson("Brooke", "admin")).toBe("brooke");
    expect(defaultPerson("Karen", "operations")).toBe("karen");
    // No tab of their own: owners start on Julie's view.
    expect(defaultPerson("Liz", "admin")).toBe("julie");
    expect(defaultPerson("Sam", "marketing")).toBe("brooke");
  });

  it("a remembered tab is kept only if they may still open it", () => {
    expect(pickPerson("karen", "Julie", "owner")).toBe("karen");
    expect(pickPerson("julie", "Karen", "operations")).toBe("karen");
    expect(pickPerson("nonsense", "Brooke", "admin")).toBe("brooke");
  });
});
