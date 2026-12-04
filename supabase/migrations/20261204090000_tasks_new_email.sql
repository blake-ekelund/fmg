-- Task List: email owners about new tasks every three hours
-- (/api/cron/task-new-email).
--
-- created_by   who added the task. Filled in by the database for tasks added
--              in the app (the signed-in person); null for tasks the system
--              adds itself (key dates, Amazon deposit day, Sage).
-- notified_at  when the owner was told about the task by email. The job picks
--              up tasks where this is empty, so each task is emailed once.
--
-- Every task that exists today is marked as already told, so the first run
-- doesn't email the whole backlog.
alter table public.tasks
  add column if not exists created_by uuid default auth.uid() references auth.users (id) on delete set null,
  add column if not exists notified_at timestamptz;

update public.tasks set notified_at = coalesce(created_at, now()) where notified_at is null;

create index if not exists tasks_not_notified_idx
  on public.tasks (created_at)
  where notified_at is null;
