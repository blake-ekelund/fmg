import { NextResponse } from "next/server";
import { requireInternalUser } from "@/lib/email/server-auth";
import { supabaseServer as db } from "@/lib/supabaseServer";
import { canOpenPath } from "@/components/navConfig";
import type { UserRole } from "@/components/UserContext";
import { centralToday, dateString, scheduleFor } from "@/lib/chatActions";
import { uuid } from "@/lib/chat";

const fail = (error: string, status=400) => NextResponse.json({error},{status});

export async function POST(request: Request) {
  const user = await requireInternalUser(request);
  const role = user?.access as UserRole | null;
  if (!user || !canOpenPath(role,"/chat") || !canOpenPath(role,"/task-list")) return fail("Task access required.",403);
  const input = await request.json().catch(() => null);
  if (!input || !uuid(input.id) || typeof input.name !== "string" || !input.name.trim() || input.name.length>180 ||
      typeof input.description !== "string" || input.description.length > 5000 ||
      !["Low","Medium","High"].includes(input.priority) || !["once","repeat"].includes(input.mode))
    return fail("Check the task name, details and priority.");
  let owner: string | null = null;
  if (input.owner) {
    if (!uuid(input.owner)) return fail("Choose a teammate.");
    const person = await db.from("profiles").select("first_name,access").eq("id",input.owner).maybeSingle();
    if (!person.data?.first_name?.trim() || !canOpenPath(person.data.access as UserRole,"/task-list")) return fail("Choose a current teammate.");
    owner = person.data.first_name.trim();
  }

  const row = {
    id:input.id, created_by:user.id, name:input.name.trim(), owner, priority:input.priority,
    description:input.description.trim() || null,
  };
  const repeat = input.mode==="repeat";
  const schedule = repeat ? scheduleFor(input.rule,input.start,centralToday()) : null;
  if (repeat && !schedule) return fail("Choose a valid schedule that starts after today.");
  if (!repeat && input.due && !dateString(input.due)) return fail("Check the due date.");
  const table = repeat ? "recurring_tasks" : "tasks";
  // One insert per action. The existing scheduler owns the first and later
  // scheduled occurrences, so creating a schedule never adds an early task.
  const record = schedule
    ? { ...row, ...schedule.rule, starts_on:input.start, active:true }
    : { ...row, status:"todo", completed:false, due_date:input.due || null };
  const result = await db.from(table).insert(record);
  if (result.error?.code === "23505") {
    const prior = await db.from(table).select(Object.keys(record).join(",")).eq("id",input.id).eq("created_by",user.id).maybeSingle();
    const saved = prior.data as Record<string,unknown> | null;
    if (!saved || Object.entries(record).some(([key,value])=>saved[key]!==value))
      return fail("Could not verify the saved task. Check Task List.",409);
  } else if (result.error) return fail("Could not save the task. Please retry.",503);
  return NextResponse.json({id:row.id,first:schedule?.first ?? null});
}
