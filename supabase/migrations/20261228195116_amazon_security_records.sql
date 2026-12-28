-- The app verifies the owner or staff member before using the service role.
-- Immutable snapshots retain the text and actor at approval. No incident
-- attachments, passwords, tokens or MFA secrets belong in these records.
create table public.amazon_security_records (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  actor_id uuid not null,
  kind text not null check (kind in ('draft','approved','ack','controls','incident','notified')),
  previous_id uuid references public.amazon_security_records(id),
  payload jsonb not null check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 60000)
);
alter table public.amazon_security_records enable row level security;
revoke all on public.amazon_security_records from public, anon, authenticated, service_role;
grant select, insert on public.amazon_security_records to service_role;
create index amazon_security_date on public.amazon_security_records(kind,created_at desc);
create unique index amazon_security_ack on public.amazon_security_records(actor_id, previous_id) where kind='ack';
create unique index amazon_security_notice on public.amazon_security_records(previous_id) where kind='notified';
-- Optimistic concurrency for policy revisions and the separate controls log.
create unique index amazon_security_revision on public.amazon_security_records
  ((case when kind='controls' then 'controls' else 'plan' end),previous_id)
  nulls not distinct where kind in ('draft','approved','controls');

-- Keep the record of prior passwords. An out-of-band password change
-- invalidates FMG's verification until staff choose a password through FMG.
alter table public.staff_password_state add column requires_reset boolean not null default false;
create schema if not exists fmg_security;
revoke all on schema fmg_security from public, anon, authenticated;
create function fmg_security.invalidate_staff_password() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.staff_password_state set requires_reset=true
  where user_id=new.id and not requires_reset;
  return new;
end;
$$;
revoke all on function fmg_security.invalidate_staff_password() from public, anon, authenticated;
create trigger fmg_password_changed after update of encrypted_password on auth.users
for each row when (old.encrypted_password is distinct from new.encrypted_password)
execute function fmg_security.invalidate_staff_password();
