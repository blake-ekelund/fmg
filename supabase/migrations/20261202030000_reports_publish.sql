-- Reports: publish, audience and dashboard pins.
--
-- Publish: a report is built as a draft (is_draft, migration 20261129020000)
-- and Published when its creator is happy. Once published, edits by its
-- editors (creator / owner / admin, and Sage on their behalf) are held in
-- `pending` — { title?, description?, widgets?, period? } — and only reach the
-- team, the scheduled email and the Excel copy when someone clicks Publish
-- changes. Discard throws them away.
--
-- Audience: who can open a published report.
--   team    everyone on staff whose role includes Reports (the old behaviour)
--   roles   only the roles in audience_roles
--   private only its creator
-- Every viewer still sees only the data their own role allows (queries re-run
-- under the viewer's role), so audience narrows who sees the report at all.
--
-- Pins: a person pins report tiles to their own dashboard. A pin is dropped
-- from the dashboard when its tile is removed or the person loses access.
--
-- Written/read only by service-role API routes. RLS on with no policies.

alter table custom_reports
  add column if not exists is_draft boolean not null default false,
  add column if not exists audience text not null default 'team',
  add column if not exists audience_roles text[] not null default '{}',
  add column if not exists pending jsonb,
  add column if not exists published_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'custom_reports_audience_check') then
    alter table custom_reports
      add constraint custom_reports_audience_check check (audience in ('team', 'roles', 'private'));
  end if;
end $$;

-- Reports already on the team's list count as published.
update custom_reports set published_at = coalesce(published_at, updated_at) where not is_draft;

create table if not exists report_pins (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  report_id  uuid not null references custom_reports (id) on delete cascade,
  widget_id  text not null,
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, report_id, widget_id)
);

create index if not exists report_pins_user_idx on report_pins (user_id, position);

comment on table report_pins is
  'Report tiles a person pinned to their own dashboard. Service-role API only; RLS on with no policies.';

alter table report_pins enable row level security;
