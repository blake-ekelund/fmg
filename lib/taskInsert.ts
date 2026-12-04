import { supabaseServer } from "@/lib/supabaseServer";

/**
 * Add a task on someone's behalf from server code, recording who it was for
 * the new-task email ("Added by Julie"; see /api/cron/task-new-email). Tasks
 * added in the browser get created_by from the database itself; server code
 * has to say it. Until migration 20261204090000 is pushed the column isn't
 * there, so the task is added without it.
 */
export async function insertTaskAs(createdBy: string | null, row: Record<string, unknown>): Promise<{ id: string | null; error: string | null }> {
  const add = (r: Record<string, unknown>) => supabaseServer.from("tasks").insert(r).select("id").single();
  let { data, error } = await add(createdBy ? { ...row, created_by: createdBy } : row);
  if (error && createdBy && /created_by/i.test(error.message)) ({ data, error } = await add(row));
  return { id: (data as { id: string } | null)?.id ?? null, error: error?.message ?? null };
}
