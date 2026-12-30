-- Only the staff API can append revisions. A concurrent edit to the same
-- revision loses the unique-key race and receives a conflict, never an overwrite.
create table public.sage_brain_versions (
  topic text not null check (topic ~ '^[a-z][a-z-]{0,48}$'),
  revision integer not null check (revision > 0),
  action text not null check (action in ('draft','approve','pause')),
  content text not null check (char_length(trim(content)) between 1 and 1800),
  approved text check (char_length(trim(approved)) between 1 and 1800),
  actor uuid not null,
  saved_at timestamptz not null default now(),
  primary key (topic,revision),
  check (action <> 'approve' or (approved is not null and content = approved)),
  check (action <> 'pause' or approved is null)
);
alter table public.sage_brain_versions enable row level security;
revoke all on public.sage_brain_versions from public, anon, authenticated, service_role;
grant select, insert on public.sage_brain_versions to service_role;

create view public.sage_brain_current with (security_invoker = true) as
  select distinct on (topic) topic, revision, action, content, approved, saved_at
  from public.sage_brain_versions
  order by topic, revision desc;
revoke all on public.sage_brain_current from public, anon, authenticated, service_role;
grant select on public.sage_brain_current to service_role;
