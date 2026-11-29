-- Task List: "push" a task to its owner.
--
-- Pushing stamps the task so it shows at the top of the owner's dashboard
-- task list and in their notification bell (counting toward the badge until
-- they open the bell), whatever its due date. Cleared by un-pushing; a Done
-- task simply stops showing. Best-effort everywhere: without these columns
-- the Push button reports that the database update is needed, and the bell
-- and dashboard fall back to due-date tasks only.
alter table public.tasks
  add column if not exists pushed_at timestamptz,
  add column if not exists pushed_by text;

create index if not exists tasks_pushed_at_idx
  on public.tasks (pushed_at)
  where pushed_at is not null;
