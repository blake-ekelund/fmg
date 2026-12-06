-- Offboarding (lib/offboarding.ts, Settings → Team).
-- One row each time someone is taken off the team: when they left (or when
-- FMG was told), when their FMG access was removed, and a checklist of the
-- other systems their access must be closed in. Everything is due within 24
-- hours of left_at. The row is the evidence that it was done in time.
create table if not exists staff_offboardings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid,
  name text not null,
  email text,
  role text,
  -- When the person left, or when FMG learned they no longer need access. The 24 hours run from here.
  left_at timestamptz not null,
  started_at timestamptz not null default now(),
  started_by uuid references auth.users (id) on delete set null,
  started_by_name text not null,
  -- 'team' = removed from the Team list, 'review' = removed in an access review.
  source text not null default 'team',
  -- When FMG access (role, two-step sign-in, connected mailbox) was actually removed.
  fmg_removed_at timestamptz,
  -- [{ key, label, state: null | 'done' | 'na', at, by }]
  checklist jsonb not null default '[]'::jsonb,
  completed_at timestamptz,
  notes text
);

comment on table staff_offboardings is
  'Each removal from the team with its 24-hour checklist of other systems. Service-role only; RLS on with no policies.';

create index if not exists staff_offboardings_open_idx on staff_offboardings (started_at desc) where completed_at is null;

alter table staff_offboardings enable row level security;
