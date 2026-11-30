import { beforeEach, describe, expect, it, vi } from "vitest";

/* A tiny in-memory stand-in for the Supabase calls the store makes. */
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ t: {} as Record<string, Record<string, unknown>[]> }));
vi.mock("@/lib/supabaseServer", () => ({
  supabaseServer: {
    from(table: string) {
      const rows = (db.t[table] ??= []);
      let hit: Row[] = rows;
      let patch: Row | null = null;
      const done = () => {
        if (patch) hit.forEach((r) => Object.assign(r, patch));
        return { data: hit.map((r) => ({ ...r })), error: null };
      };
      const q = {
        select: () => q,
        order: () => q,
        in: (c: string, v: unknown[]) => {
          hit = hit.filter((r) => v.includes(r[c]));
          return q;
        },
        eq: (c: string, v: unknown) => {
          hit = hit.filter((r) => r[c] === v);
          return q;
        },
        update: (p: Row) => {
          patch = p;
          return q;
        },
        insert: async (r: Row) => {
          if (rows.some((x) => x.id === r.id)) return { error: { code: "23505" } };
          rows.push(r);
          return { error: null };
        },
        upsert: async (r: Row) => {
          const old = rows.find((x) => x.key_date_id === r.key_date_id && x.year === r.year);
          if (old) Object.assign(old, r);
          else rows.push({ date_override: null, task_id: null, done_at: null, done_by: null, reminded: [], ...r });
          return { error: null };
        },
        then: (ok: (v: unknown) => unknown) => Promise.resolve(done()).then(ok),
      };
      return q;
    },
  },
}));

import { ensureTasks, keyDateEvents, listKeyDates, setDone, setYearDate } from "@/lib/keyDatesStore";

const TODAY = "2026-11-30";
const base = { kind: "deadline", tentative: false, repeats: true, notes: null };

beforeEach(() => {
  db.t = {
    key_dates: [
      { ...base, id: "cat", name: "Catalog", section: "Winter", month: 12, day: 1, holiday: null, first_year: 2026, ready_days: 0, lead_amount: 60, lead_unit: "days", owner: "Julie", checklist: ["Proof"], sort: 1 },
      { ...base, id: "val", name: "Valentine's", section: "Ecom", month: 2, day: 14, holiday: "valentines", first_year: 2027, ready_days: 21, lead_amount: 5, lead_unit: "weeks", owner: null, checklist: [], sort: 2 },
    ],
    key_date_runs: [],
    tasks: [],
  };
});

describe("key dates store", () => {
  it("creates each task once, only when it's time, and not again if deleted", async () => {
    expect(await ensureTasks(TODAY)).toEqual(["Catalog 2026"]);
    expect(db.t.tasks[0]).toMatchObject({ owner: "Julie", due_date: "2026-12-01", priority: "High" });
    expect(db.t.tasks[0].description).toContain("- [ ] Proof");
    expect(await ensureTasks(TODAY)).toEqual([]);
    db.t.tasks = [];
    expect(await ensureTasks(TODAY)).toEqual([]);
    expect((await listKeyDates(TODAY))![0].state).toBe("due_soon");
  });

  it("the task and the key date finish and re-open together", async () => {
    await ensureTasks(TODAY);
    db.t.tasks[0].status = "done";
    expect((await listKeyDates(TODAY))![0].current?.year).toBe(2027);
    db.t.tasks[0].status = "todo";
    expect((await listKeyDates(TODAY))![0].current?.year).toBe(2026);
    await setDone("cat", 2026, true, "Blake");
    expect(db.t.tasks[0]).toMatchObject({ status: "done", completed: true });
    db.t.tasks = [];
    expect((await listKeyDates(TODAY))![0].lastDone).toMatchObject({ year: 2026, doneBy: "Blake" });
  });

  it("moving one year's date moves its task", async () => {
    await ensureTasks(TODAY);
    await setYearDate("cat", 2026, "2026-12-15");
    expect(db.t.tasks[0].due_date).toBe("2026-12-15");
    await expect(setYearDate("cat", 2026, "2027-01-15")).rejects.toThrow("2026");
  });

  it("puts start and due on the calendar and names the tasks they replace", async () => {
    await ensureTasks(TODAY);
    const { events, taskIds } = await keyDateEvents("2026-11-01", "2027-02-28");
    expect(events.map((e) => `${e.date} ${e.title}`)).toEqual([
      "2026-12-01 Due: Catalog",
      "2026-12-20 Start: Valentine's",
      "2027-01-24 Ready: Valentine's",
    ]);
    expect(taskIds).toEqual([db.t.tasks[0].id]);
  });
});
