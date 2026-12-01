import { describe, expect, it } from "vitest";
import { appendUpdate, daysUntil, dueLabel, formatTaskDate, linkParts, parseTaskText, taskPreview } from "../taskText";

describe("parseTaskText", () => {
  it("splits paragraphs, numbered steps and bullets", () => {
    expect(parseTaskText("Intro\nmore\n1. One\n2. Two\n\nAfter\n- a\n- b")).toEqual([
      { type: "p", lines: ["Intro", "more"] },
      { type: "ol", items: [{ n: 1, text: "One" }, { n: 2, text: "Two" }] },
      { type: "p", lines: ["After"] },
      { type: "ul", items: ["a", "b"] },
    ]);
  });

  it("reads back an appended update", () => {
    const notes = appendUpdate("Old note", "Blake", "Sent it.\nWaiting.", new Date(2026, 11, 1, 14, 5));
    expect(parseTaskText(notes)).toEqual([
      { type: "p", lines: ["Old note"] },
      { type: "by", name: "Blake", when: "Dec 1, 2026, 2:05 PM" },
      { type: "p", lines: ["Sent it.", "Waiting."] },
    ]);
    expect(taskPreview(notes)).toBe("Old note Sent it. Waiting.");
  });
});

describe("linkParts", () => {
  const links = (s: string) => linkParts(s).filter((p) => p.href);

  it("always gives back the whole line", () => {
    for (const s of ["a (https://x.co/a). b", "hi", "/products/412-00-04.", "x@y.com, z"])
      expect(linkParts(s).map((p) => p.text).join("")).toBe(s);
  });
  it("opens this app's pages in place", () => {
    expect(links("Go to (app.fragrancemarketinggroup.com/accounting/amazon-payments).")).toEqual([
      { text: "app.fragrancemarketinggroup.com/accounting/amazon-payments", href: "/accounting/amazon-payments", internal: true },
    ]);
    expect(links("Example page: /products/412-00-04.")).toEqual([
      { text: "/products/412-00-04", href: "/products/412-00-04", internal: true },
    ]);
  });
  it("leaves ordinary slashes alone", () => {
    expect(links("and/or Dec 12/15 NI /Sassy Payments → Reports (.txt)")).toEqual([]);
  });
  it("finds screenshots and emails", () => {
    expect(links("Screenshot: https://x.co/a.png")[0].image).toBe(true);
    expect(links("hello@send.example.com")[0].href).toBe("mailto:hello@send.example.com");
  });
});

describe("dates", () => {
  const now = new Date(2026, 11, 1, 15, 0);
  it("calls today Today all day long", () => {
    expect(formatTaskDate("2026-12-01", now)).toBe("Today");
    expect(formatTaskDate("2026-12-02", now)).toBe("Tomorrow");
    expect(formatTaskDate("2026-11-30", now)).toBe("Yesterday");
    expect(daysUntil("2026-12-15", now)).toBe(14);
  });
  it("says how late", () => {
    expect(dueLabel("2026-11-21", now)).toBe("10 days late");
    expect(dueLabel("2026-11-30", now)).toBe("1 day late");
  });
});
