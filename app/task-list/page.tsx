"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Plus,
  Search,
  Clock,
  AlertCircle,
  Trash2,
  ChevronUp,
  ChevronDown,
  X,
  Check,
  Minus,
  List,
  CalendarDays,
  BellRing,
  Users,
  CircleDot,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import clsx from "clsx";

import { supabase } from "@/lib/supabaseClient";
import { AddTaskModal, type Task, type TaskStatus } from "@/components/tasks/AddTaskModal";
import { DeleteTaskModal } from "@/components/tasks/DeleteTaskModal";
import { TaskCalendar } from "@/components/tasks/TaskCalendar";
import { daysUntil, formatTaskDate, saveTaskOrder, taskPreview } from "@/lib/taskText";
import { useTeamOwners, getOwnerColor } from "@/lib/team-owners";
import PageMeta from "@/components/PageMeta";
import GlassMultiSelect from "@/components/ui/GlassMultiSelect";
import { ListSkeleton } from "@/components/Skeletons";
import { useUser } from "@/components/UserContext";

type ViewMode = "list" | "calendar";

/** Which slice of the list is showing. "open" (everything not Done) is the default. */
type Scope = "open" | "overdue" | "today" | "week" | "pushed" | "done";

const SCOPES: { value: Scope; label: string; tone?: string }[] = [
  { value: "open", label: "Open" },
  { value: "overdue", label: "Overdue", tone: "text-red-600" },
  { value: "today", label: "Due today" },
  { value: "week", label: "Next 7 days" },
  { value: "pushed", label: "Pushed" },
  { value: "done", label: "Done" },
];

/** The Status filter. It narrows within the tab that is showing: Done tasks only appear on the Done tab. */
const STATUS_OPTIONS = [
  { value: "todo", label: "To do", dot: "bg-gray-400" },
  { value: "in_progress", label: "In progress", dot: "bg-sky-500" },
  { value: "done", label: "Done", dot: "bg-emerald-500" },
];

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function inScope(t: Task, scope: Scope, today: string, weekEnd: string): boolean {
  const done = (t.status ?? "todo") === "done";
  if (scope === "done") return done;
  if (done) return false;
  switch (scope) {
    case "overdue":
      return !!t.due_date && t.due_date < today;
    case "today":
      return t.due_date === today;
    case "week":
      return !!t.due_date && t.due_date >= today && t.due_date <= weekEnd;
    case "pushed":
      return !!t.pushed_at;
    default:
      return true;
  }
}

/* ─── Main Page ─── */

export default function TaskListPage() {
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const { owners } = useTeamOwners();
  const { profile } = useUser();
  const me = profile?.first_name?.trim() || "";

  // View
  const [view, setView] = useState<ViewMode>("list");

  // Filters
  const [search, setSearch] = useState("");
  const [ownerFilter, setOwnerFilter] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [scope, setScope] = useState<Scope>("open");

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [defaultStatus, setDefaultStatus] = useState<TaskStatus>("todo");
  const [defaultDueDate, setDefaultDueDate] = useState<string | undefined>(undefined);
  const [deleteTask, setDeleteTask] = useState<Task | null>(null);

  // Multi-select: ids of checked tasks, plus the last one clicked (shift-click
  // selects the range between it and the next one, in on-screen order).
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);

  const loadTasks = useCallback(async () => {
    const { data } = await supabase
      .from("tasks")
      .select("*")
      .order("created_at", { ascending: false });

    setTasks((data as Task[]) ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    loadTasks();
  }, [loadTasks]);

  /* ─── Filtering ─── */

  // The filters live in the address (?filter=overdue&owner=Julie,Brooke&status=todo&q=…&view=calendar):
  // the morning overdue email links here, and coming back from a task's page
  // finds the list as it was left.
  const [urlRead, setUrlRead] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const f = params.get("filter");
    const o = params.get("owner");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of the URL on load
    if (f && SCOPES.some((x) => x.value === f)) setScope(f as Scope);
    if (o) setOwnerFilter(o.split(",").map((x) => x.trim()).filter(Boolean));
    const st = params.get("status");
    if (st) setStatusFilter(st.split(",").filter((x) => STATUS_OPTIONS.some((s) => s.value === x)));
    if (params.get("q")) setSearch(params.get("q")!);
    if (params.get("view") === "calendar") setView("calendar");
    setUrlRead(true);
  }, []);

  const listUrl = useMemo(() => {
    const params = new URLSearchParams();
    if (scope !== "open") params.set("filter", scope);
    if (ownerFilter.length) params.set("owner", ownerFilter.join(","));
    if (statusFilter.length) params.set("status", statusFilter.join(","));
    if (search.trim()) params.set("q", search.trim());
    if (view !== "list") params.set("view", view);
    const qs = params.toString();
    return qs ? `/task-list?${qs}` : "/task-list";
  }, [scope, ownerFilter, statusFilter, search, view]);

  useEffect(() => {
    if (urlRead) window.history.replaceState(null, "", window.location.pathname + listUrl.slice("/task-list".length));
  }, [urlRead, listUrl]);

  // Search, owner and status first; the scope tabs count and slice what's left.
  const matchingTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    const ownerSet = new Set(ownerFilter.map((o) => o.toLowerCase()));
    const statusSet = new Set(statusFilter);
    return tasks.filter((t) => {
      if (q && ![t.name, t.description, t.notes].some((v) => (v ?? "").toLowerCase().includes(q))) return false;
      if (ownerSet.size && !ownerSet.has((t.owner ?? "").toLowerCase())) return false;
      if (statusSet.size && !statusSet.has(t.status ?? "todo")) return false;
      return true;
    });
  }, [tasks, search, ownerFilter, statusFilter]);

  const { today, weekEnd } = useMemo(() => {
    const now = new Date();
    const end = new Date(now);
    end.setDate(now.getDate() + 7);
    return { today: ymd(now), weekEnd: ymd(end) };
  }, []);

  const scopeCounts = useMemo(() => {
    const counts = {} as Record<Scope, number>;
    for (const sc of SCOPES) counts[sc.value] = matchingTasks.filter((t) => inScope(t, sc.value, today, weekEnd)).length;
    return counts;
  }, [matchingTasks, today, weekEnd]);

  const filteredTasks = useMemo(
    () => matchingTasks.filter((t) => inScope(t, scope, today, weekEnd)),
    [matchingTasks, scope, today, weekEnd],
  );

  // Selection only ever covers tasks you can see (filters drop hidden ones).
  const visibleIds = useMemo(() => new Set(filteredTasks.map((t) => t.id)), [filteredTasks]);
  const selectedIds = useMemo(() => [...selected].filter((id) => visibleIds.has(id)), [selected, visibleIds]);

  /* ─── Bulk actions ─── */

  async function bulkUpdate(patch: Partial<Pick<Task, "status" | "priority" | "owner" | "due_date" | "completed">>) {
    const ids = selectedIds;
    if (!ids.length) return;
    setBulkBusy(true);
    const idSet = new Set(ids);
    setTasks((prev) => prev.map((t) => (idSet.has(t.id) ? { ...t, ...patch } : t)));
    const { error } = await supabase.from("tasks").update(patch).in("id", ids);
    setBulkBusy(false);
    if (error) {
      alert(`Couldn't update the selected tasks: ${error.message}`);
      loadTasks();
    }
  }

  async function confirmBulkDelete() {
    const ids = selectedIds;
    if (!ids.length) return;
    setBulkBusy(true);
    const { error } = await supabase.from("tasks").delete().in("id", ids);
    setBulkBusy(false);
    setBulkDeleteOpen(false);
    if (error) {
      alert(`Couldn't delete the selected tasks: ${error.message}`);
    } else {
      setSelected(new Set());
    }
    loadTasks();
  }

  /* ─── Push to owner ───
     Stamps the task so it sits at the top of its owner's dashboard task list
     and shows in their notification bell (lighting the badge until they open
     it), whatever the due date. Pushing again clears it. */

  async function setPushed(ids: string[], on: boolean) {
    if (!ids.length) return;
    const idSet = new Set(ids);
    const targets = tasks.filter((t) => idSet.has(t.id));
    if (on) {
      const ownerless = targets.filter((t) => !t.owner);
      if (ownerless.length === targets.length) {
        alert("Give the task an owner first — a push goes to the owner's dashboard and bell.");
        return;
      }
    }
    const pushIds = on ? targets.filter((t) => t.owner).map((t) => t.id) : ids;
    const patch = on ? { pushed_at: new Date().toISOString(), pushed_by: me || null } : { pushed_at: null, pushed_by: null };
    const pushSet = new Set(pushIds);
    setTasks((prev) => prev.map((t) => (pushSet.has(t.id) ? { ...t, ...patch } : t)));
    const { error } = await supabase.from("tasks").update(patch).in("id", pushIds);
    if (error) {
      alert(
        /pushed_at|pushed_by|schema cache/i.test(error.message)
          ? "Pushing tasks needs a database update that hasn't been run yet. Ask Blake to run it."
          : `Couldn't push: ${error.message}`,
      );
      loadTasks();
    }
  }

  /* ─── Actions ─── */

  function openNewTask(status: TaskStatus = "todo", dueDate?: string) {
    setDefaultStatus(status);
    setDefaultDueDate(dueDate);
    setModalOpen(true);
  }

  async function changeStatus(task: Task, newStatus: TaskStatus) {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === task.id ? { ...t, status: newStatus, completed: newStatus === "done" } : t
      )
    );
    const { error } = await supabase
      .from("tasks")
      .update({ status: newStatus, completed: newStatus === "done" })
      .eq("id", task.id);
    if (error) {
      alert(`Couldn't change the status of "${task.name}" (${error.message}). Try again.`);
      loadTasks();
    }
  }

  async function confirmDelete() {
    if (!deleteTask) return;
    const { error } = await supabase.from("tasks").delete().eq("id", deleteTask.id);
    if (error) alert(`Couldn't delete "${deleteTask.name}" (${error.message}). Try again.`);
    setDeleteTask(null);
    loadTasks();
  }

  return (
    <>
      <PageMeta title="Task List" description="Team to-dos with owners, priorities, and due dates." />
      <div className="px-4 md:px-8 py-4 md:py-5 space-y-3">
        {/* Filter bar + actions (single row): every control is the same glass and height */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Search */}
          <div className="relative flex-1 min-w-[180px] max-w-[300px]">
            <Search size={14} className="pointer-events-none absolute left-3 top-1/2 z-10 -translate-y-1/2 text-ink-subtle" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search tasks and notes…"
              className="glass-input w-full pl-9 pr-3 placeholder:text-ink-subtle"
            />
          </div>

          {/* Owner and status: pick as many as you like; none means all */}
          <GlassMultiSelect
            icon={<Users size={15} />}
            label="Owner"
            options={owners.map((o) => ({
              value: o,
              label: o,
              dot: getOwnerColor(o),
              hint: me && o.toLowerCase() === me.toLowerCase() ? "(me)" : undefined,
            }))}
            selected={ownerFilter}
            onChange={setOwnerFilter}
          />
          <GlassMultiSelect
            icon={<CircleDot size={15} />}
            label="Status"
            options={STATUS_OPTIONS}
            selected={statusFilter}
            onChange={setStatusFilter}
          />
          {(ownerFilter.length > 0 || statusFilter.length > 0 || search.trim()) && (
            <button
              type="button"
              onClick={() => {
                setOwnerFilter([]);
                setStatusFilter([]);
                setSearch("");
              }}
              className="text-xs font-medium text-ink-muted transition hover:text-ink"
            >
              Clear filters
            </button>
          )}

          {/* View toggle */}
          <div className="glass-seg ml-auto" role="group" aria-label="View">
            <button type="button" className="glass-btn" aria-pressed={view === "list"} onClick={() => setView("list")}>
              <List size={15} />
              List
            </button>
            <button type="button" className="glass-btn" aria-pressed={view === "calendar"} onClick={() => setView("calendar")}>
              <CalendarDays size={15} />
              Calendar
            </button>
          </div>

          {/* New task */}
          <button type="button" onClick={() => openNewTask("todo")} className="glass-btn glass-btn-primary">
            <Plus size={16} className="icon-turn" />
            New task
          </button>
        </div>

        {/* ─── Scope tabs with live counts ─── */}
        <div className="flex flex-wrap items-center gap-1 border-b border-brand-900/10">
          {SCOPES.map((sc) => {
            const n = scopeCounts[sc.value];
            const active = scope === sc.value;
            return (
              <button
                key={sc.value}
                onClick={() => setScope(sc.value)}
                className={clsx(
                  "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium transition",
                  active ? "border-brand-700 text-brand-800" : "border-transparent text-ink-muted hover:text-ink",
                )}
              >
                {sc.label}
                <span
                  className={clsx(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                    n > 0 && sc.value === "overdue"
                      ? "bg-red-100 text-red-700"
                      : active
                        ? "bg-brand-700 text-white"
                        : "bg-white/70 text-ink-muted",
                  )}
                >
                  {n}
                </span>
              </button>
            );
          })}
        </div>

        {/* ─── Bulk action bar (only while tasks are selected) ─── */}
        {view === "list" && selectedIds.length > 0 && (
          <BulkBar
            count={selectedIds.length}
            owners={owners}
            busy={bulkBusy}
            onStatus={(status) => {
              void bulkUpdate({ status, completed: status === "done" });
              // Finished tasks drop out of view — don't leave them silently ticked.
              if (status === "done" && scope !== "done") setSelected(new Set());
            }}
            onPriority={(priority) => bulkUpdate({ priority })}
            onOwner={(owner) => bulkUpdate({ owner })}
            onDueDate={(due_date) => bulkUpdate({ due_date })}
            onPush={() => setPushed(selectedIds, true)}
            onDelete={() => setBulkDeleteOpen(true)}
            onClear={() => setSelected(new Set())}
          />
        )}

        {/* ─── Content ─── */}
        {view === "list" ? (
          <ListView
            tasks={filteredTasks}
            loading={loading}
            selected={selected}
            onSelectionChange={setSelected}
            onOpenTask={(t) => router.push(`/task-list/${t.id}`)}
            listUrl={listUrl}
            onStatusChange={changeStatus}
            onDelete={(t) => setDeleteTask(t)}
            onTogglePush={(t) => setPushed([t.id], !t.pushed_at)}
            onAdd={openNewTask}
            resetKey={`${scope}|${ownerFilter.join(",")}|${statusFilter.join(",")}|${search}`}
          />
        ) : (
          <TaskCalendar
            tasks={filteredTasks}
            onClickTask={(t) => {
              // Previous / next steps through the list, so the calendar has none.
              saveTaskOrder({ ids: [t.id], back: listUrl });
              router.push(`/task-list/${t.id}`);
            }}
            onNewTaskOnDay={(iso) => openNewTask("todo", iso)}
          />
        )}
      </div>

      {/* Modals */}
      <AddTaskModal
        open={modalOpen}
        defaultStatus={defaultStatus}
        defaultDueDate={defaultDueDate}
        onClose={() => setModalOpen(false)}
        onSaved={loadTasks}
      />
      <DeleteTaskModal
        open={!!deleteTask}
        taskName={deleteTask?.name}
        onCancel={() => setDeleteTask(null)}
        onConfirm={confirmDelete}
      />
      <DeleteTaskModal
        open={bulkDeleteOpen}
        taskName={`${selectedIds.length} selected task${selectedIds.length === 1 ? "" : "s"}`}
        onCancel={() => setBulkDeleteOpen(false)}
        onConfirm={confirmBulkDelete}
      />
    </>
  );
}

/* ═══════════════════════════════════════════════════
   LIST VIEW — single flat table
   ═══════════════════════════════════════════════════ */

const SORT_KEYS = ["name", "status", "priority", "due_date", "owner"] as const;
type SortKey = (typeof SORT_KEYS)[number];
const SORT_KEY = "fmg.tasks.sort";
type SortDir = "asc" | "desc";

const STATUS_WEIGHT: Record<string, number> = { in_progress: 0, todo: 1, done: 2 };
const PRIORITY_WEIGHT: Record<string, number> = { High: 0, Medium: 1, Low: 2 };

function compareNullable(
  a: string | null | undefined,
  b: string | null | undefined,
  cmp: (x: string, y: string) => number,
): number {
  const ae = a == null || a === "";
  const be = b == null || b === "";
  if (ae && be) return 0;
  if (ae) return 1;  // empty values always last
  if (be) return -1;
  return cmp(a as string, b as string);
}

function defaultSort(a: Task, b: Task): number {
  const sa = STATUS_WEIGHT[a.status ?? "todo"] ?? 1;
  const sb = STATUS_WEIGHT[b.status ?? "todo"] ?? 1;
  if (sa !== sb) return sa - sb;
  const pa = PRIORITY_WEIGHT[a.priority ?? "Medium"] ?? 1;
  const pb = PRIORITY_WEIGHT[b.priority ?? "Medium"] ?? 1;
  if (pa !== pb) return pa - pb;
  if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
  if (a.due_date) return -1;
  if (b.due_date) return 1;
  return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
}

function ListView({
  tasks,
  loading,
  selected,
  onSelectionChange,
  onOpenTask,
  listUrl,
  onStatusChange,
  onDelete,
  onTogglePush,
  onAdd,
  resetKey,
}: {
  tasks: Task[];
  loading: boolean;
  selected: Set<string>;
  onSelectionChange: (update: (prev: Set<string>) => Set<string>) => void;
  onOpenTask: (t: Task) => void;
  /** This list's address, filters included: where a task's page goes back to. */
  listUrl: string;
  onStatusChange: (t: Task, s: TaskStatus) => void;
  onDelete: (t: Task) => void;
  onTogglePush: (t: Task) => void;
  onAdd: (status: TaskStatus) => void;
  /** Changes when the filters do — sends the list back to page 1. */
  resetKey: string;
}) {
  // sortKey === null means "use the smart default sort" (status → priority → due).
  const [sortKey, setSortKey] = useState<SortKey | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  function handleSort(key: SortKey) {
    const dir: SortDir = sortKey === key && sortDir === "asc" ? "desc" : "asc";
    setSortKey(key);
    setSortDir(dir);
    try {
      window.sessionStorage.setItem(SORT_KEY, `${key}:${dir}`);
    } catch {
      /* private mode — the sort just isn't kept */
    }
  }

  // Kept for the visit, so opening a task and coming back doesn't reshuffle.
  useEffect(() => {
    try {
      const [key, dir] = (window.sessionStorage.getItem(SORT_KEY) ?? "").split(":");
      if (!SORT_KEYS.includes(key as SortKey)) return;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of a saved preference
      setSortKey(key as SortKey);
      setSortDir(dir === "desc" ? "desc" : "asc");
    } catch {
      /* private mode */
    }
  }, []);

  const sortedTasks = useMemo(() => {
    if (sortKey === null) {
      return [...tasks].sort(defaultSort);
    }
    const mult = sortDir === "asc" ? 1 : -1;
    return [...tasks].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = a.name.localeCompare(b.name);
          break;
        case "status": {
          const sa = STATUS_WEIGHT[a.status ?? "todo"] ?? 1;
          const sb = STATUS_WEIGHT[b.status ?? "todo"] ?? 1;
          cmp = sa - sb;
          break;
        }
        case "priority": {
          const pa = PRIORITY_WEIGHT[a.priority ?? "Medium"] ?? 1;
          const pb = PRIORITY_WEIGHT[b.priority ?? "Medium"] ?? 1;
          cmp = pa - pb;
          break;
        }
        case "due_date":
          // For dates we don't multiply nulls — empty values always trail.
          return compareNullable(a.due_date, b.due_date, (x, y) =>
            (x.localeCompare(y)) * mult,
          );
        case "owner":
          return compareNullable(a.owner, b.owner, (x, y) =>
            (x.localeCompare(y)) * mult,
          );
      }
      if (cmp !== 0) return cmp * mult;
      // Stable tiebreaker on name so the order doesn't jitter.
      return a.name.localeCompare(b.name);
    });
  }, [tasks, sortKey, sortDir]);

  // A task's page steps through this list, in this order.
  useEffect(() => {
    if (!loading) saveTaskOrder({ ids: sortedTasks.map((t) => t.id), back: listUrl });
  }, [loading, sortedTasks, listUrl]);

  /* ─── Pagination ─── */
  const [pageSize, setPageSize] = useState<number>(25);
  const [page, setPage] = useState(0);
  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(PAGE_SIZE_KEY));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time read of a saved preference
      if (PAGE_SIZES.includes(saved)) setPageSize(saved);
    } catch {
      /* private mode — default size */
    }
  }, []);
  // New filters = a new list: back to page 1 (adjusted during render, so the
  // old page never paints against the new rows).
  const [lastReset, setLastReset] = useState(resetKey);
  if (resetKey !== lastReset) {
    setLastReset(resetKey);
    setPage(0);
  }
  const pageCount = Math.max(1, Math.ceil(sortedTasks.length / pageSize));
  const safePage = Math.min(page, pageCount - 1); // e.g. the last page emptied out
  const pageStart = safePage * pageSize;
  const pageTasks = sortedTasks.slice(pageStart, pageStart + pageSize);

  // Shift-click range anchor (a task id, in on-screen order).
  const [anchor, setAnchor] = useState<string | null>(null);
  const visibleSelected = pageTasks.filter((t) => selected.has(t.id)).length;
  const allState: "none" | "some" | "all" =
    visibleSelected === 0 ? "none" : visibleSelected === pageTasks.length ? "all" : "some";

  // Updaters build on the latest selection, so quick successive clicks
  // never overwrite each other.
  function toggleOne(task: Task, shift: boolean) {
    const ids = pageTasks.map((t) => t.id);
    const a = shift && anchor ? ids.indexOf(anchor) : -1;
    const b = ids.indexOf(task.id);
    onSelectionChange((prev) => {
      const next = new Set(prev);
      if (a !== -1 && b !== -1) {
        const on = !prev.has(task.id);
        for (const id of ids.slice(Math.min(a, b), Math.max(a, b) + 1)) {
          if (on) next.add(id);
          else next.delete(id);
        }
      } else if (next.has(task.id)) next.delete(task.id);
      else next.add(task.id);
      return next;
    });
    setAnchor(task.id);
  }

  function toggleAll() {
    const all = allState === "all";
    onSelectionChange((prev) => {
      const next = new Set(prev);
      for (const t of pageTasks) {
        if (all) next.delete(t.id);
        else next.add(t.id);
      }
      return next;
    });
  }

  const tableHeader = (
    <div className="hidden md:grid grid-cols-[20px_1fr_120px_72px_92px_110px_52px] gap-3 px-5 py-2.5 glass-table-head items-center">
      <Checkbox
        state={allState}
        onToggle={toggleAll}
        label={allState === "all" ? "Unselect every task on this page" : "Select every task on this page"}
        disabled={pageTasks.length === 0}
      />
      <SortHeader label="Task" sortKey="name" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
      <SortHeader label="Status" sortKey="status" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
      <SortHeader label="Priority" sortKey="priority" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
      <SortHeader label="Due Date" sortKey="due_date" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
      <SortHeader label="Owner" sortKey="owner" activeKey={sortKey} dir={sortDir} onSort={handleSort} />
      <span />
    </div>
  );

  let body: React.ReactNode;
  if (loading) {
    body = (
      <ListSkeleton rows={6} avatar={false} label="Loading tasks…" />
    );
  } else if (sortedTasks.length === 0) {
    body = (
      <button
        type="button"
        onClick={() => onAdd("todo")}
        className="w-full flex items-center justify-center gap-1.5 px-4 py-6 text-sm font-medium text-ink-muted hover:bg-white/50 hover:text-ink transition"
      >
        <Plus size={14} />
        Create task
      </button>
    );
  } else {
    body = (
      <div className="glass-rows">
        {pageTasks.map((task) => (
          <TaskRow
            key={task.id}
            task={task}
            selected={selected.has(task.id)}
            onToggleSelect={(shift) => toggleOne(task, shift)}
            onOpen={() => onOpenTask(task)}
            onStatusChange={(s) => onStatusChange(task, s)}
            onDelete={() => onDelete(task)}
            onTogglePush={() => onTogglePush(task)}
          />
        ))}
      </div>
    );
  }

  return (
    <div className="glass-card overflow-hidden">
      {tableHeader}
      {body}
      {!loading && sortedTasks.length > 0 && (
        <Pager
          page={safePage}
          pageCount={pageCount}
          pageSize={pageSize}
          total={sortedTasks.length}
          onPage={setPage}
          onPageSize={(n) => {
            setPageSize(n);
            setPage(0);
            try {
              window.localStorage.setItem(PAGE_SIZE_KEY, String(n));
            } catch {
              /* ignore */
            }
          }}
        />
      )}
    </div>
  );
}

/* ─── Pager ─── */

const PAGE_SIZES = [25, 50, 100];
const PAGE_SIZE_KEY = "fmg.tasks.pageSize";

/** Page numbers to show: first, last, and a window around the current one. */
function pageWindow(page: number, pageCount: number): (number | "gap")[] {
  const keep = new Set([0, pageCount - 1, page - 1, page, page + 1]);
  const out: (number | "gap")[] = [];
  let prev = -1;
  for (let i = 0; i < pageCount; i++) {
    if (!keep.has(i)) continue;
    if (i - prev > 1) out.push("gap");
    out.push(i);
    prev = i;
  }
  return out;
}

function Pager({
  page,
  pageCount,
  pageSize,
  total,
  onPage,
  onPageSize,
}: {
  page: number;
  pageCount: number;
  pageSize: number;
  total: number;
  onPage: (p: number) => void;
  onPageSize: (n: number) => void;
}) {
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  const btn =
    "inline-flex h-7 min-w-7 items-center justify-center rounded-md px-2 text-xs font-medium transition disabled:opacity-30 disabled:cursor-not-allowed";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 glass-table-foot px-5 py-2.5">
      <div className="flex items-center gap-3 text-xs text-gray-500">
        <span className="tabular-nums">
          {from}–{to} of {total}
        </span>
        <label className="inline-flex items-center gap-1.5">
          Rows
          <select
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
            className="rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-xs text-gray-700 focus:outline-none focus:ring-2 focus:ring-gray-300"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
      {pageCount > 1 && (
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPage(page - 1)}
            disabled={page === 0}
            className={clsx(btn, "text-gray-600 hover:bg-white/80")}
            aria-label="Previous page"
          >
            <ChevronLeft size={14} />
          </button>
          {pageWindow(page, pageCount).map((p, i) =>
            p === "gap" ? (
              <span key={`gap-${i}`} className="px-1 text-xs text-gray-400">
                …
              </span>
            ) : (
              <button
                key={p}
                type="button"
                onClick={() => onPage(p)}
                aria-current={p === page ? "page" : undefined}
                className={clsx(btn, "tabular-nums", p === page ? "bg-brand-700 text-white" : "text-gray-600 hover:bg-white/80")}
              >
                {p + 1}
              </button>
            ),
          )}
          <button
            type="button"
            onClick={() => onPage(page + 1)}
            disabled={page >= pageCount - 1}
            className={clsx(btn, "text-gray-600 hover:bg-white/80")}
            aria-label="Next page"
          >
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  activeKey,
  dir,
  onSort,
}: {
  label: string;
  sortKey: SortKey;
  activeKey: SortKey | null;
  dir: SortDir;
  onSort: (key: SortKey) => void;
}) {
  const active = activeKey === sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={clsx(
        "inline-flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider transition text-left",
        active ? "text-gray-700" : "text-gray-400 hover:text-gray-600",
      )}
    >
      <span>{label}</span>
      {active ? (
        dir === "asc" ? (
          <ChevronUp size={11} />
        ) : (
          <ChevronDown size={11} />
        )
      ) : (
        <ChevronUp size={11} className="opacity-0 group-hover:opacity-30" />
      )}
    </button>
  );
}

/* ─── Task Row ─── */

const STATUS_DROPDOWN: { value: TaskStatus; label: string; dot: string }[] = [
  { value: "todo", label: "To Do", dot: "bg-gray-400" },
  { value: "in_progress", label: "In Progress", dot: "bg-blue-500" },
  { value: "done", label: "Done", dot: "bg-green-500" },
];

function TaskRow({
  task,
  selected,
  onToggleSelect,
  onOpen,
  onStatusChange,
  onDelete,
  onTogglePush,
}: {
  task: Task;
  selected: boolean;
  onToggleSelect: (shift: boolean) => void;
  onOpen: () => void;
  onStatusChange: (s: TaskStatus) => void;
  onDelete: () => void;
  onTogglePush: () => void;
}) {
  const pushed = !!task.pushed_at && !isDoneStatus(task);
  const isDone = task.status === "done";
  const isOverdue = !!task.due_date && daysUntil(task.due_date) < 0 && !isDone;
  const preview = taskPreview(task.description) || taskPreview(task.notes);

  return (
    <div
      onClick={onOpen}
      className={clsx(
        "flex flex-wrap md:grid md:grid-cols-[20px_1fr_120px_72px_92px_110px_52px] gap-x-3 gap-y-2 px-5 py-3 group cursor-pointer transition items-center",
        selected
          ? "bg-blue-50/70 hover:bg-blue-50"
          : isOverdue
            ? "bg-red-50/40 hover:bg-red-50/60"
            : "hover:bg-white/60"
      )}
    >
      {/* Select */}
      <Checkbox
        state={selected ? "all" : "none"}
        onToggle={(shift) => onToggleSelect(shift)}
        label={selected ? `Unselect ${task.name}` : `Select ${task.name}`}
      />

      {/* Task name + description. On phones it takes the rest of the first line
          and the details wrap underneath. */}
      <div className="min-w-0 basis-[calc(100%-2rem)]">
        <div className="flex items-center gap-1.5 min-w-0">
          <Link
            href={`/task-list/${task.id}`}
            // The row opens it too; without this, one click would do both.
            onClick={(e) => e.stopPropagation()}
            className={clsx(
              "text-sm font-medium md:truncate rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400",
              isDone ? "text-gray-400 line-through" : "text-gray-900",
            )}
          >
            {task.name}
          </Link>
          {pushed && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-600"
              title={`Pushed to ${task.owner ?? "the owner"}${task.pushed_by ? ` by ${task.pushed_by}` : ""}: on their dashboard and in their bell`}
            >
              <BellRing size={10} />
              Pushed
            </span>
          )}
        </div>
        {preview && <div className="text-xs leading-5 text-gray-500 line-clamp-2 mt-0.5">{preview}</div>}
      </div>

      {/* Status dropdown */}
      <div onClick={(e) => e.stopPropagation()} className="ml-7 md:ml-0">
        <select
          value={task.status ?? "todo"}
          onChange={(e) => onStatusChange(e.target.value as TaskStatus)}
          aria-label={`Status of ${task.name}`}
          className={clsx(
            "w-full rounded-md border px-2 py-1 text-xs font-medium cursor-pointer focus:outline-none focus:ring-2 focus:ring-gray-300 transition",
            task.status === "done"
              ? "border-green-200 bg-green-50 text-green-700"
              : task.status === "in_progress"
              ? "border-blue-200 bg-blue-50 text-blue-700"
              : "border-gray-200 bg-gray-50 text-gray-700"
          )}
        >
          {STATUS_DROPDOWN.map((s) => (
            <option key={s.value} value={s.value}>{s.label}</option>
          ))}
        </select>
      </div>

      {/* Priority */}
      <div className="min-w-0">
        {task.priority ? (
          <span
            className={clsx("text-[10px] font-medium rounded px-1.5 py-0.5", {
              "bg-red-100 text-red-700": task.priority === "High",
              "bg-amber-100 text-amber-700": task.priority === "Medium",
              "bg-gray-100 text-gray-500": task.priority === "Low",
            })}
          >
            {task.priority}
          </span>
        ) : (
          <span className="text-xs text-gray-300">—</span>
        )}
      </div>

      {/* Due date */}
      <div className="min-w-0">
        {task.due_date ? (
          <span
            className={clsx("inline-flex items-center gap-1 text-[11px] tabular-nums whitespace-nowrap", {
              "text-red-600 font-medium": isOverdue,
              "text-gray-500": !isOverdue,
            })}
          >
            {isOverdue && <AlertCircle size={10} />}
            <Clock size={10} />
            {formatTaskDate(task.due_date)}
          </span>
        ) : (
          <span className="text-xs text-gray-300">—</span>
        )}
      </div>

      {/* Owner avatar */}
      <div className="ml-7 min-w-0 md:ml-0">
        {task.owner ? (
          <span className="inline-flex min-w-0 items-center gap-1.5" title={task.owner}>
            <span
              className={clsx(
                "inline-flex shrink-0 items-center justify-center h-6 w-6 rounded-full text-[10px] font-bold text-white",
                getOwnerColor(task.owner)
              )}
            >
              {task.owner[0]}
            </span>
            <span className="truncate text-xs text-gray-600">{task.owner}</span>
          </span>
        ) : (
          <span className="text-xs text-gray-300">—</span>
        )}
      </div>

      {/* Push to owner + delete */}
      <div className="ml-auto md:ml-0 flex items-center justify-end gap-3 md:gap-2">
        {!isDone && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onTogglePush();
            }}
            title={
              pushed
                ? "Pushed — click to take it back off their dashboard and bell"
                : task.owner
                  ? `Push to ${task.owner}'s dashboard and notification bell`
                  : "Set an owner to push this task"
            }
            aria-label={pushed ? "Un-push task" : "Push task to its owner"}
            className={clsx(
              "transition",
              pushed ? "text-indigo-600 hover:text-indigo-800" : "md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 text-gray-400 hover:text-indigo-600",
            )}
          >
            <BellRing size={13} />
          </button>
        )}
        <button
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          title="Delete"
          aria-label={`Delete ${task.name}`}
          className="md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 text-gray-400 hover:text-red-500 transition"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}

const isDoneStatus = (t: Task) => (t.status ?? "todo") === "done";

/* ─── Selection checkbox ─── */

function Checkbox({
  state,
  onToggle,
  label,
  disabled,
}: {
  state: "none" | "some" | "all";
  onToggle: (shift: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={state === "all" ? true : state === "some" ? "mixed" : false}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onToggle(e.shiftKey);
      }}
      className={clsx(
        "flex h-4 w-4 items-center justify-center rounded border transition disabled:opacity-30",
        state === "none"
          ? "border-gray-300 bg-white hover:border-gray-500"
          : "border-gray-900 bg-gray-900 text-white"
      )}
    >
      {state === "all" ? <Check size={11} strokeWidth={3} /> : state === "some" ? <Minus size={11} strokeWidth={3} /> : null}
    </button>
  );
}

/* ─── Bulk action bar ─── */

const PRIORITIES = ["High", "Medium", "Low"] as const;

function BulkBar({
  count,
  owners,
  busy,
  onStatus,
  onPriority,
  onOwner,
  onDueDate,
  onPush,
  onDelete,
  onClear,
}: {
  count: number;
  owners: string[];
  busy: boolean;
  onStatus: (s: TaskStatus) => void;
  onPriority: (p: string) => void;
  onOwner: (o: string | null) => void;
  onDueDate: (d: string | null) => void;
  onPush: () => void;
  onDelete: () => void;
  onClear: () => void;
}) {
  const selectClass =
    "rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-xs text-white focus:outline-none focus:ring-2 focus:ring-white/30 [&>option]:text-gray-900";
  return (
    <div className="sticky top-2 z-20 flex flex-wrap items-center gap-2 rounded-xl bg-gray-900 px-3 py-2 text-white shadow-lg">
      <span className="px-1 text-sm font-medium tabular-nums">
        {count} selected
      </span>
      <span className="h-4 w-px bg-white/20" />
      <select
        aria-label="Set status"
        value=""
        disabled={busy}
        onChange={(e) => e.target.value && onStatus(e.target.value as TaskStatus)}
        className={selectClass}
      >
        <option value="">Status…</option>
        {STATUS_DROPDOWN.map((s) => (
          <option key={s.value} value={s.value}>{s.label}</option>
        ))}
      </select>
      <select
        aria-label="Set priority"
        value=""
        disabled={busy}
        onChange={(e) => e.target.value && onPriority(e.target.value)}
        className={selectClass}
      >
        <option value="">Priority…</option>
        {PRIORITIES.map((p) => (
          <option key={p} value={p}>{p}</option>
        ))}
      </select>
      <select
        aria-label="Set owner"
        value=""
        disabled={busy}
        onChange={(e) => {
          if (!e.target.value) return;
          onOwner(e.target.value === "__none" ? null : e.target.value);
        }}
        className={selectClass}
      >
        <option value="">Owner…</option>
        {owners.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
        <option value="__none">No owner</option>
      </select>
      <label className="inline-flex items-center gap-1.5 text-xs text-white/70">
        Due
        <input
          type="date"
          aria-label="Set due date"
          disabled={busy}
          onChange={(e) => e.target.value && onDueDate(e.target.value)}
          className="rounded-lg border border-white/15 bg-white/10 px-2 py-0.5 text-xs text-white [color-scheme:dark] focus:outline-none focus:ring-2 focus:ring-white/30"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => onDueDate(null)}
          className="rounded px-1 text-white/60 hover:text-white"
          title="Clear the due date"
        >
          clear
        </button>
      </label>
      <button
        type="button"
        disabled={busy}
        onClick={onPush}
        title="Put these on their owners' dashboards and notification bells"
        className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-2.5 py-1 text-xs font-medium text-white hover:bg-white/20"
      >
        <BellRing size={13} /> Push to owners
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={onDelete}
        className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium text-rose-300 hover:bg-white/10 hover:text-rose-200"
      >
        <Trash2 size={13} /> Delete
      </button>
      <button
        type="button"
        onClick={onClear}
        className="rounded-lg p-1 text-white/60 hover:bg-white/10 hover:text-white"
        aria-label="Clear selection"
        title="Clear selection"
      >
        <X size={15} />
      </button>
    </div>
  );
}
