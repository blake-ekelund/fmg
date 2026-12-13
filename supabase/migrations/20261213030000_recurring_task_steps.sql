-- Repeating tasks made of steps: each step has its own person and due day,
-- and becomes its own task on the day the rule lands on
-- (lib/recurringTasks.ts RuleStep; daily job lib/recurringTasksStore.ts).
--
-- steps is a list of { name, owner, due, description }, where due is
--   'bd:3'   the 3rd business day of the month
--   'day:15' the 15th (the business day before when that is a day off)
--   'eom'    the last business day of the month
--   'plus:2' two days after the tasks appear
-- Null or empty means the rule is one task, as before.

alter table public.recurring_tasks
  add column if not exists steps jsonb;

-- Commissions, the way Blake laid it out on 2026-12-13: four steps through
-- the month. Step 3 keeps the name the dashboard's commission card looks for.
with people as (
  select
    (select first_name from public.profiles where access is not null and access <> 'rep' and first_name ilike 'Julie' limit 1) as julie,
    (select first_name from public.profiles where access = 'owner' and first_name is not null order by first_name limit 1) as blake
)
insert into public.recurring_tasks (name, description, owner, priority, frequency, day_rule, due_days, due_day, steps)
select
  'Commissions for {last_month}',
  null,
  people.blake,
  'High', 'monthly', 'first_business', 0, null,
  jsonb_build_array(
    jsonb_build_object(
      'name', 'Upload the A/R report for {month}',
      'owner', people.julie,
      'due', 'bd:1',
      'description', E'1. In QuickBooks open Reports → Customers & Receivables → A/R Aging Summary.\n2. Export it to Excel.\n3. Upload it on Accounting → A/R (/accounting/ar) and pick the date the report was run, or attach the file to Sage and ask her to add it to A/R.\nReps see their customers'' open balances from this report, and the commission report needs it.'
    ),
    jsonb_build_object(
      'name', 'Build the commission report for {last_month}',
      'owner', people.blake,
      'due', 'bd:3',
      'description', 'Bring last month''s sales and the A/R report together into the commission report.'
    ),
    jsonb_build_object(
      'name', 'Pay commissions for {last_month}',
      'owner', people.julie,
      'due', 'bd:5',
      'description', 'Pay each rep from the commission report. Mark this done (or use Mark paid on the dashboard) once they''re sent.'
    ),
    jsonb_build_object(
      'name', 'Enter {last_month} commissions in QuickBooks',
      'owner', people.julie,
      'due', 'eom',
      'description', 'Enter the commission payments in QuickBooks Online.'
    )
  )
from people
where not exists (select 1 from public.recurring_tasks where name = 'Commissions for {last_month}');

-- The two single tasks this replaces are paused, not deleted, so nothing is
-- added twice. Turn one back on from Task List → Repeating if it is wanted.
update public.recurring_tasks
set active = false
where steps is null
  and name in ('Upload the A/R report for {month}', 'Pay commissions for {last_month}');
