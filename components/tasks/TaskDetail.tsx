"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  BellRing,
  Check,
  ChevronLeft,
  ChevronRight,
  Link2,
  Loader2,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import clsx from "clsx";

import type { Task, TaskPriority, TaskStatus } from "@/components/tasks/AddTaskModal";
import { AutoTextarea, EditableTaskText, EditableTaskTitle } from "@/components/tasks/TaskText";
import { getOwnerColor } from "@/lib/team-owners";
import { daysUntil, dueLabel } from "@/lib/taskText";

/** The fields a task page can change. */
export type TaskPatch = Partial<
  Pick<Task, "name" | "description" | "notes" | "status" | "completed" | "priority" | "owner" | "due_date" | "pushed_at" | "pushed_by">
>;

const STATUSES: { value: TaskStatus; label: string; on: string }[] = [
  { value: "todo", label: "To Do", on: "border-gray-400 bg-gray-100 text-gray-800" },
  { value: "in_progress", label: "In Progress", on: "border-blue-300 bg-blue-50 text-blue-700" },
  { value: "done", label: "Done", on: "border-green-300 bg-green-50 text-green-700" },
];

const PRIORITIES: { value: TaskPriority; on: string }[] = [
  { value: "Low", on: "border-gray-400 bg-gray-100 text-gray-700" },
  { value: "Medium", on: "border-amber-300 bg-amber-50 text-amber-700" },
  { value: "High", on: "border-red-300 bg-red-50 text-red-700" },
];

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Quick picks for moving a due date. Next Monday is never today. */
function quickDates(now = new Date()): { label: string; date: string }[] {
  const plus = (n: number) => ymd(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
  return [
    { label: "Today", date: plus(0) },
    { label: "Tomorrow", date: plus(1) },
    { label: "Next Monday", date: plus((8 - now.getDay()) % 7 || 7) },
    { label: "In a week", date: plus(7) },
  ];
}

export function TaskDetail({
  task,
  owners,
  me,
  saving,
  error,
  back,
  prevId,
  nextId,
  position,
  onPatch,
  onAddUpdate,
  onTogglePush,
  onDelete,
  onDismissError,
}: {
  task: Task;
  owners: string[];
  me: string;
  saving: "idle" | "saving" | "saved";
  error: string | null;
  /** Where "Task List" goes: the list with its filters still on. */
  back: string;
  prevId: string | null;
  nextId: string | null;
  position: string | null;
  onPatch: (patch: TaskPatch) => void;
  onAddUpdate: (body: string) => Promise<boolean>;
  onTogglePush: () => void;
  onDelete: () => void;
  onDismissError: () => void;
}) {
  // Posting an update changes the notes under an open editor: start it over.
  const [notesVersion, setNotesVersion] = useState(0);
  const status = task.status ?? "todo";
  const done = status === "done";
  const late = !done && !!task.due_date && daysUntil(task.due_date) < 0;
  const dueToday = !done && !!task.due_date && daysUntil(task.due_date) === 0;
  const pushed = !done && !!task.pushed_at;
  // A teammate who left, or an old spelling, still shows as this task's owner.
  const ownerChoices =
    task.owner && !owners.some((o) => o.toLowerCase() === task.owner!.toLowerCase()) ? [...owners, task.owner] : owners;

  const setStatus = (s: TaskStatus) => onPatch({ status: s, completed: s === "done" });

  return (
    <div className="mx-auto max-w-6xl px-4 py-4 md:px-8 md:py-5">
      {/* Where you are, and stepping through the list */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link href={back} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 transition hover:text-gray-900">
          <ArrowLeft size={15} /> Task List
        </Link>
        <span className="ml-auto inline-flex items-center gap-1 text-xs text-gray-500" aria-live="polite">
          {saving === "saving" && (
            <>
              <Loader2 size={12} className="animate-spin" /> Saving…
            </>
          )}
          {saving === "saved" && (
            <>
              <Check size={12} className="text-green-600" /> Saved
            </>
          )}
        </span>
        {position && (
          <div className="inline-flex items-center gap-1">
            <StepLink id={prevId} label="Previous task">
              <ChevronLeft size={15} />
            </StepLink>
            <span className="px-1 text-xs tabular-nums text-gray-500">{position}</span>
            <StepLink id={nextId} label="Next task">
              <ChevronRight size={15} />
            </StepLink>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800">
          <AlertCircle size={16} className="mt-0.5 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <button type="button" onClick={onDismissError} aria-label="Dismiss" className="shrink-0 text-red-500 hover:text-red-800">
            <X size={15} />
          </button>
        </div>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* ─── The task ─── */}
        <div className="min-w-0 rounded-2xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 px-5 py-5 md:px-8 md:py-6">
            <EditableTaskTitle key={task.id} value={task.name} done={done} onSave={(name) => onPatch({ name })} />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {done ? (
                <button
                  type="button"
                  onClick={() => setStatus("todo")}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 transition hover:border-gray-300"
                >
                  <RotateCcw size={14} /> Reopen
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setStatus("done")}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gray-900 px-3 py-1.5 text-sm font-medium text-white transition hover:bg-gray-800"
                >
                  <Check size={14} /> Mark done
                </button>
              )}
              {done && <Chip className="bg-green-50 text-green-700">Done</Chip>}
              {late && (
                <Chip className="bg-red-50 text-red-700">
                  <AlertCircle size={12} /> {dueLabel(task.due_date!)}
                </Chip>
              )}
              {dueToday && <Chip className="bg-amber-50 text-amber-700">Due today</Chip>}
              {pushed && (
                <Chip className="bg-indigo-50 text-indigo-700">
                  <BellRing size={12} /> Pushed{task.owner ? ` to ${task.owner}` : ""}
                  {task.pushed_by ? ` by ${task.pushed_by}` : ""}
                </Chip>
              )}
            </div>
          </div>

          <div className="space-y-8 px-5 py-6 md:px-8">
            <EditableTaskText
              key={`d-${task.id}`}
              label="Description"
              value={task.description ?? ""}
              placeholder="Add a description: what needs to happen, and anything the owner needs to do it."
              onSave={(v) => onPatch({ description: v.trim() || null })}
            />
            <div>
              <EditableTaskText
                key={`n-${task.id}-${notesVersion}`}
                label="Notes & updates"
                value={task.notes ?? ""}
                placeholder="No notes yet. Add one here, or post an update below."
                onSave={(v) => onPatch({ notes: v.trim() || null })}
              />
              <UpdateBox
                key={`u-${task.id}`}
                me={me}
                onAdd={async (body) => {
                  const ok = await onAddUpdate(body);
                  if (ok) setNotesVersion((v) => v + 1);
                  return ok;
                }}
              />
            </div>
          </div>
        </div>

        {/* ─── Details ─── */}
        <aside className="space-y-5 rounded-2xl border border-gray-200 bg-white p-5 lg:sticky lg:top-4">
          <Field label="Status">
            <div className="grid grid-cols-3 gap-1.5">
              {STATUSES.map((s) => (
                <Pill key={s.value} active={status === s.value} on={s.on} onClick={() => setStatus(s.value)}>
                  {s.label}
                </Pill>
              ))}
            </div>
          </Field>

          <Field label="Owner">
            <div className="flex flex-wrap gap-1.5">
              {ownerChoices.map((o) => {
                const active = (task.owner ?? "").toLowerCase() === o.toLowerCase();
                return (
                  <Pill
                    key={o}
                    active={active}
                    on="border-gray-900 bg-gray-900 text-white"
                    onClick={() => onPatch({ owner: active ? null : o })}
                    title={active ? "Click to clear the owner" : `Give this to ${o}`}
                  >
                    <span className={clsx("h-2 w-2 rounded-full", getOwnerColor(o))} />
                    {o}
                  </Pill>
                );
              })}
            </div>
          </Field>

          <Field label="Due date" hint={task.due_date && !done ? dueLabel(task.due_date) : undefined} hintClass={late ? "text-red-600" : "text-gray-500"}>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                aria-label="Due date"
                value={task.due_date?.slice(0, 10) ?? ""}
                onChange={(e) => onPatch({ due_date: e.target.value || null })}
                className="w-full min-w-0 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-gray-300"
              />
              {task.due_date && (
                <button
                  type="button"
                  onClick={() => onPatch({ due_date: null })}
                  aria-label="Clear the due date"
                  title="Clear the due date"
                  className="shrink-0 rounded-lg p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                >
                  <X size={15} />
                </button>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {quickDates().map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => onPatch({ due_date: q.date })}
                  className={clsx(
                    "rounded-md px-2 py-1 text-xs transition",
                    task.due_date === q.date ? "bg-gray-200 text-gray-900" : "bg-gray-50 text-gray-600 hover:bg-gray-100 hover:text-gray-900",
                  )}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Priority">
            <div className="grid grid-cols-3 gap-1.5">
              {PRIORITIES.map((p) => (
                <Pill key={p.value} active={task.priority === p.value} on={p.on} onClick={() => onPatch({ priority: p.value })}>
                  {p.value}
                </Pill>
              ))}
            </div>
          </Field>

          <div className="space-y-0.5 border-t border-gray-100 pt-3">
            {!done && (
              <ActionRow
                icon={<BellRing size={14} />}
                onClick={onTogglePush}
                disabled={!task.owner && !pushed}
                title={pushed ? "Take it off their dashboard and bell" : "Put this on the owner's dashboard and in their bell"}
              >
                {pushed ? "Take back the push" : task.owner ? `Push to ${task.owner}` : "Push (needs an owner)"}
              </ActionRow>
            )}
            <CopyLink />
            <ActionRow icon={<Trash2 size={14} />} onClick={onDelete} danger>
              Delete task
            </ActionRow>
          </div>

          <p className="border-t border-gray-100 pt-3 text-xs text-gray-500">
            Created{" "}
            {new Date(task.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
          </p>
        </aside>
      </div>
    </div>
  );
}

/* ─── Pieces ─── */

function StepLink({ id, label, children }: { id: string | null; label: string; children: React.ReactNode }) {
  const cls = "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-white";
  if (!id)
    return (
      <span className={clsx(cls, "text-gray-300")} aria-hidden>
        {children}
      </span>
    );
  return (
    <Link
      href={`/task-list/${id}`}
      aria-label={label}
      title={label}
      className={clsx(cls, "text-gray-600 transition hover:border-gray-300 hover:text-gray-900")}
    >
      {children}
    </Link>
  );
}

function Chip({ className, children }: { className: string; children: React.ReactNode }) {
  return <span className={clsx("inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-medium", className)}>{children}</span>;
}

function Field({
  label,
  hint,
  hintClass,
  children,
}: {
  label: string;
  hint?: string;
  hintClass?: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium text-gray-500">{label}</span>
        {hint && <span className={clsx("text-xs font-medium", hintClass)}>{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Pill({
  active,
  on,
  onClick,
  title,
  children,
}: {
  active: boolean;
  on: string;
  onClick: () => void;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      title={title}
      onClick={onClick}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs font-medium transition",
        active ? on : "border-gray-200 bg-white text-gray-600 hover:border-gray-300 hover:text-gray-900",
      )}
    >
      {children}
    </button>
  );
}

function ActionRow({
  icon,
  onClick,
  disabled,
  danger,
  title,
  children,
}: {
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={clsx(
        "-mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition disabled:cursor-not-allowed disabled:text-gray-400 disabled:hover:bg-transparent",
        danger ? "text-red-600 hover:bg-red-50" : "text-gray-700 hover:bg-gray-100",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function CopyLink() {
  const [copied, setCopied] = useState(false);
  return (
    <ActionRow
      icon={copied ? <Check size={14} className="text-green-600" /> : <Link2 size={14} />}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(window.location.href);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          /* clipboard blocked: the address bar has the same link */
        }
      }}
    >
      {copied ? "Link copied" : "Copy link"}
    </ActionRow>
  );
}

/** Posts a dated update under your name, at the end of the notes. */
function UpdateBox({ me, onAdd }: { me: string; onAdd: (body: string) => Promise<boolean> }) {
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  async function post() {
    if (!body.trim() || busy) return;
    setBusy(true);
    // What was typed stays put if it couldn't be saved.
    if (await onAdd(body)) setBody("");
    setBusy(false);
  }

  return (
    <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50/60 p-3">
      <AutoTextarea
        value={body}
        minRows={2}
        disabled={busy}
        aria-label="Write an update"
        placeholder="Write an update…"
        onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            void post();
          }
        }}
        className="block w-full resize-none overflow-hidden rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm leading-6 text-gray-800 placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-300"
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="text-xs text-gray-500">Added with the date and {me ? `your name (${me})` : "your name"}.</span>
        <button
          type="button"
          onClick={() => void post()}
          disabled={busy || !body.trim()}
          className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-medium text-white transition hover:bg-gray-800 disabled:opacity-40"
        >
          {busy ? "Posting…" : "Post update"}
        </button>
      </div>
    </div>
  );
}
