-- Only a short-lived handshake. No conversation, model output, draft or credential.
create table public.fmg_sage_live_steps (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null,
  decision text check (decision in ('continue','stop')),
  expires_at timestamptz not null default (now() + interval '3 minutes')
);
alter table public.fmg_sage_live_steps enable row level security;
revoke all on public.fmg_sage_live_steps from public, anon, authenticated;
grant select,insert,update,delete on public.fmg_sage_live_steps to service_role;
create index fmg_sage_live_expiry on public.fmg_sage_live_steps (expires_at);
