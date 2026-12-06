-- Staff and rep password rules (lib/passwordPolicy.ts, lib/staffSecurity.ts).
-- One row per person who has set a password through FMG: when it was last
-- changed (it expires after 365 days and can't be changed again for a day) and
-- salted fingerprints of their last 10 passwords, so none can be reused.
-- The passwords themselves live only in Supabase Auth.
create table if not exists staff_password_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  changed_at timestamptz not null default now(),
  -- [{ salt, hash }], newest first, at most 10. scrypt, never the password.
  history jsonb not null default '[]'::jsonb
);

comment on table staff_password_state is
  'When each staff/rep password was last changed and fingerprints of the last 10. Service-role only; RLS on with no policies.';

alter table staff_password_state enable row level security;
