-- Key Dates (/key-dates): the deadlines that can't be missed.
-- SAFE TO APPLY ANY TIME (two new tables, nothing else touched).
--
-- A key date is a rule: the day itself (month + day, or a holiday from
-- lib/marketingDays), how long before it everything has to be ready, and how
-- long the work takes. The app works out the start-by and due dates each year.
-- A run is one year of one key date: its task, whether it's done, the
-- reminders sent, and the real date when it differs that year.
--
-- Read and written only by the app's server routes (service role), so RLS is
-- on with no policies.

create table if not exists public.key_dates (
  id            uuid primary key default gen_random_uuid(),
  name          text not null,
  section       text not null default 'Other',
  -- deadline: work with a start and a due date. event: just a day to know about.
  kind          text not null default 'deadline' check (kind in ('deadline', 'event')),
  month         int not null check (month between 1 and 12),
  day           int not null check (day between 1 and 31),
  -- A moving holiday (lib/marketingDays key); month/day are then only a fallback.
  holiday       text,
  -- The date is a placeholder until someone confirms it.
  tentative     boolean not null default false,
  repeats       boolean not null default true,
  -- The first year this counts for; the only year when it doesn't repeat.
  first_year    int not null,
  -- Ready this many days before the day itself (campaigns). 0 = due on the day.
  ready_days    int not null default 0 check (ready_days between 0 and 365),
  lead_amount   int not null default 0 check (lead_amount between 0 and 365),
  lead_unit     text not null default 'days' check (lead_unit in ('days', 'weeks', 'months')),
  -- A teammate's first name, as on tasks.
  owner         text,
  -- One line each, put in the task.
  checklist     text[] not null default '{}',
  notes         text,
  sort          int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table if not exists public.key_date_runs (
  id            uuid primary key default gen_random_uuid(),
  key_date_id   uuid not null references public.key_dates(id) on delete cascade,
  year          int not null,
  -- The real day this year, when it isn't what the rule says.
  date_override date,
  task_id       uuid,
  done_at       timestamptz,
  done_by       text,
  reminded      text[] not null default '{}',
  unique (key_date_id, year)
);

alter table public.key_dates enable row level security;
alter table public.key_date_runs enable row level security;

insert into public.key_dates
  (name, section, kind, month, day, holiday, tentative, first_year, ready_days, lead_amount, lead_unit, checklist, notes, sort)
select v.name, v.section, v.kind, v.month, v.day, v.holiday, v.tentative, v.first_year, v.ready_days, v.lead_amount, v.lead_unit, v.checklist, v.notes, v.sort
from (values
  ('Winter shows', 'Winter Shows', 'event', 1, 1, null::text, true, 2027, 0, 0, 'days', '{}'::text[], 'January. Set the real show dates.', 10),
  ('New winter catalog printed', 'Winter Shows', 'deadline', 12, 1, null, false, 2026, 0, 60, 'days', '{}', 'For the January shows. Takes 30 to 60 days to finalize.', 20),
  ('New winter products produced', 'Winter Shows', 'deadline', 12, 1, null, false, 2026, 0, 6, 'months', '{}', 'For the January shows. Takes 3 to 6 months to finalize.', 30),
  ('Summer shows', 'Summer Shows', 'event', 6, 1, null, true, 2027, 0, 0, 'days', '{}', 'June to July. Set the real show dates.', 110),
  ('Summer catalog supplement printed', 'Summer Shows', 'deadline', 5, 1, null, false, 2027, 0, 30, 'days', '{}', 'Takes 30 days to finalize.', 120),
  ('New summer products produced', 'Summer Shows', 'deadline', 6, 1, null, false, 2027, 0, 3, 'months', '{}', 'Takes 3 months to finalize.', 130),
  ('New Year / New You', 'Ecommerce', 'deadline', 1, 1, 'new-year', false, 2027, 21, 5, 'weeks', array['Web banners','Promos','Blogs','Social','Eblasts'], null, 210),
  ('Valentine''s Day', 'Ecommerce', 'deadline', 2, 14, 'valentines', false, 2027, 21, 5, 'weeks', array['Web banners','Promos','Blogs','Social','Eblasts'], null, 220),
  ('Mother''s Day', 'Ecommerce', 'deadline', 5, 9, 'mothers-day', false, 2027, 21, 5, 'weeks', array['Web banners','Promos','Blogs','Social','Eblasts'], null, 230),
  ('Father''s Day', 'Ecommerce', 'deadline', 6, 20, 'fathers-day', false, 2027, 21, 5, 'weeks', array['Web banners','Promos','Blogs','Social','Eblasts'], null, 240),
  ('Summertime', 'Ecommerce', 'deadline', 6, 21, null, true, 2027, 21, 5, 'weeks', array['Web banners','Promos','Blogs','Social','Eblasts'], 'First day of summer, until you set the date.', 250),
  ('October BCA sale', 'Ecommerce', 'deadline', 10, 1, null, true, 2027, 21, 5, 'weeks', array['Web banners','Promos','Blogs','Social','Eblasts'], 'Set the date the sale starts.', 260),
  ('Black Friday / Cyber Monday', 'Ecommerce', 'deadline', 11, 27, 'black-friday', false, 2027, 21, 5, 'weeks', array['Web banners','Promos','Blogs','Social','Eblasts'], null, 270),
  ('Weeks leading up to Christmas', 'Ecommerce', 'deadline', 12, 25, 'christmas', false, 2026, 21, 5, 'weeks', array['Web banners','Promos','Blogs','Social','Eblasts'], null, 280)
) as v(name, section, kind, month, day, holiday, tentative, first_year, ready_days, lead_amount, lead_unit, checklist, notes, sort)
where not exists (select 1 from public.key_dates);

comment on table public.key_dates is
  'Deadlines that repeat each year (/key-dates): the day, the lead time and the owner.';
