"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";

import PageMeta from "@/components/PageMeta";
import { useUser } from "@/components/UserContext";
import { DeleteTaskModal } from "@/components/tasks/DeleteTaskModal";
import { TaskDetail, type TaskPatch } from "@/components/tasks/TaskDetail";
import type { Task } from "@/components/tasks/AddTaskModal";
import { supabase } from "@/lib/supabaseClient";
import { appendUpdate, readTaskOrder, type TaskOrder } from "@/lib/taskText";
import { useTeamOwners } from "@/lib/team-owners";

/* One task on its own page: read it properly, edit it in place (every change
   saves itself), and step to the next one on the list. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default function TaskPage() {
  const { id } = useParams<{ id: string }>();
  // A fresh page per task, so nothing typed on one can land on another.
  return <TaskPageBody key={id} id={id} />;
}

function TaskPageBody({ id }: { id: string }) {
  const router = useRouter();
  const { profile } = useUser();
  const { owners } = useTeamOwners();
  const me = profile?.first_name?.trim() || "";

  const [task, setTask] = useState<Task | null>(null);
  const [load, setLoad] = useState<"loading" | "ready" | "missing" | "failed">("loading");
  const [order, setOrder] = useState<TaskOrder | null>(null);
  const [saving, setSaving] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);

  const fetchTask = useCallback(async () => {
    if (!UUID.test(id)) {
      setLoad("missing");
      return;
    }
    const { data, error: e } = await supabase.from("tasks").select("*").eq("id", id).maybeSingle();
    if (e) setLoad("failed");
    else if (!data) setLoad("missing");
    else {
      setTask(data as Task);
      setLoad("ready");
    }
  }, [id]);

  useEffect(() => {
    void fetchTask();
    setOrder(readTaskOrder());
  }, [fetchTask]);

  /* Saves run one after another, so a quick series of changes lands in the
     order it was made. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const enqueue = useCallback(<T,>(job: () => Promise<T>): Promise<T> => {
    const run = queue.current.then(job, job);
    queue.current = run.catch(() => undefined);
    return run;
  }, []);

  /** Returns a message when it didn't save. A deleted task changes no rows. */
  const write = useCallback(
    async (patch: TaskPatch): Promise<string | null> => {
      const { data, error: e } = await supabase.from("tasks").update(patch).eq("id", id).select("id");
      if (e) return e.message;
      return data?.length ? null : "this task has been deleted";
    },
    [id],
  );

  const patchTask = useCallback(
    (patch: TaskPatch) => {
      setTask((t) => (t ? { ...t, ...patch } : t));
      setSaving("saving");
      void enqueue(async () => {
        let problem: string | null;
        try {
          problem = await write(patch);
        } catch (e) {
          problem = e instanceof Error ? e.message : "no connection";
        }
        if (!problem) {
          setError(null);
          setSaving("saved");
          return;
        }
        setSaving("idle");
        if ("pushed_at" in patch && /pushed_at|pushed_by|schema cache/i.test(problem))
          setError("Pushing tasks needs a database update that hasn't been run yet. Ask Blake to run it.");
        else if ("description" in patch || "notes" in patch || "name" in patch)
          // Keep what was typed on screen rather than wiping it.
          setError(`Your last change didn't save (${problem}). Copy your text, then reload the page and try again.`);
        else {
          setError(`Your last change didn't save (${problem}). Try it again.`);
          void fetchTask();
        }
      });
    },
    [enqueue, write, fetchTask],
  );

  const addUpdate = useCallback(
    (body: string): Promise<boolean> =>
      enqueue(async () => {
        setSaving("saving");
        try {
          // Add to the notes as they are now, not as they were when this page
          // opened: a teammate may have posted since.
          const { data, error: e } = await supabase.from("tasks").select("notes").eq("id", id).maybeSingle();
          if (e) throw new Error(e.message);
          if (!data) throw new Error("this task has been deleted");
          const notes = appendUpdate((data as { notes: string | null }).notes, me, body, new Date());
          const problem = await write({ notes });
          if (problem) throw new Error(problem);
          setTask((t) => (t ? { ...t, notes } : t));
          setError(null);
          setSaving("saved");
          return true;
        } catch (e) {
          setSaving("idle");
          setError(`Your update didn't post (${e instanceof Error ? e.message : "no connection"}). It's still in the box: try again.`);
          return false;
        }
      }),
    [enqueue, write, id, me],
  );

  async function confirmDelete() {
    const { error: e } = await supabase.from("tasks").delete().eq("id", id);
    setDeleteOpen(false);
    if (e) {
      setError(`Couldn't delete this task (${e.message}). Try again.`);
      return;
    }
    router.push(order?.back ?? "/task-list");
  }

  const back = order?.back ?? "/task-list";
  const index = order ? order.ids.indexOf(id) : -1;

  return (
    <>
      <PageMeta title="Task" description={task?.name} />
      {load === "ready" && task ? (
        <>
          <TaskDetail
            task={task}
            owners={owners}
            me={me}
            saving={saving}
            error={error}
            back={back}
            prevId={index > 0 ? order!.ids[index - 1] : null}
            nextId={index >= 0 && index < order!.ids.length - 1 ? order!.ids[index + 1] : null}
            position={index >= 0 && order!.ids.length > 1 ? `${index + 1} of ${order!.ids.length}` : null}
            onPatch={patchTask}
            onAddUpdate={addUpdate}
            onTogglePush={() =>
              patchTask(
                task.pushed_at ? { pushed_at: null, pushed_by: null } : { pushed_at: new Date().toISOString(), pushed_by: me || null },
              )
            }
            onDelete={() => setDeleteOpen(true)}
            onDismissError={() => setError(null)}
          />
          <DeleteTaskModal open={deleteOpen} taskName={task.name} onCancel={() => setDeleteOpen(false)} onConfirm={confirmDelete} />
        </>
      ) : load === "loading" ? (
        <div className="mx-auto max-w-6xl space-y-4 px-4 py-5 md:px-8" aria-busy="true" aria-label="Loading task">
          <div className="h-5 w-28 animate-pulse rounded bg-gray-100" />
          <div className="h-72 animate-pulse rounded-2xl bg-gray-100" />
        </div>
      ) : (
        <div className="mx-auto max-w-md px-4 py-16 text-center">
          <h1 className="text-lg font-semibold text-gray-900">{load === "missing" ? "This task isn't here" : "Couldn't load this task"}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {load === "missing" ? "It may have been deleted." : "Check your connection, then reload the page."}
          </p>
          <Link href={back} className="mt-4 inline-block rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-800">
            Back to the Task List
          </Link>
        </div>
      )}
    </>
  );
}
