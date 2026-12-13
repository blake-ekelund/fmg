-- Repeating tasks (Task List → Repeating). A rule says when a task comes
-- round; the daily job /api/cron/recurring-tasks adds one task on each of
-- those days (date rules: lib/recurringTasks.ts).

create table if not exists public.recurring_tasks (
  id uuid primary key default gen_random_uuid(),
  -- {month}, {last_month}, {date} and {year} are filled in for each task.
  name text not null,
  description text,
  owner text,
  priority text not null default 'Medium',
  frequency text not null default 'monthly' check (frequency in ('weekly', 'monthly', 'quarterly', 'yearly')),
  weekday int check (weekday between 0 and 6),
  -- 'first_business', 'last_business', 'last' or '1'..'28'
  day_rule text default 'first_business',
  month int check (month between 1 and 12),
  due_days int default 0,
  due_day int check (due_day between 1 and 31),
  active boolean not null default true,
  -- No task is added for a day before this.
  starts_on date not null default current_date,
  -- The latest day a task was added for; the job never adds the same day twice.
  last_run_on date,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.recurring_tasks enable row level security;

drop policy if exists recurring_tasks_staff on public.recurring_tasks;
create policy recurring_tasks_staff on public.recurring_tasks
  for all to authenticated using (auth_is_internal()) with check (auth_is_internal());

-- Which rule a task came from (shows "Repeats" on the task).
alter table public.tasks
  add column if not exists recurring_task_id uuid references public.recurring_tasks (id) on delete set null;

-- The two Blake asked for on 2026-12-13, both on the first business day of the month.
insert into public.recurring_tasks (name, description, owner, priority, frequency, day_rule, due_days, due_day)
select
  'Upload the A/R report for {month}',
  E'1. In QuickBooks open Reports → Customers & Receivables → A/R Aging Summary.\n2. Export it to Excel.\n3. Upload it on Accounting → A/R (/accounting/ar) and pick the date the report was run, or attach the file to Sage and ask her to add it to A/R.\nReps see their customers'' open balances from this report, so it needs to be current.',
  (select first_name from public.profiles where access is not null and access <> 'rep' and first_name ilike 'Julie' limit 1),
  'High', 'monthly', 'first_business', 0, null
where not exists (select 1 from public.recurring_tasks where name = 'Upload the A/R report for {month}');

insert into public.recurring_tasks (name, description, owner, priority, frequency, day_rule, due_days, due_day)
select
  'Pay commissions for {last_month}',
  E'Rep commissions for last month are due by the 15th, or the business day before when the 15th is a weekend.\nMark this done (or use Mark paid on the dashboard) once they''re sent.',
  (select first_name from public.profiles where access = 'owner' and first_name is not null order by first_name limit 1),
  'High', 'monthly', 'first_business', null, 15
where not exists (select 1 from public.recurring_tasks where name = 'Pay commissions for {last_month}');
