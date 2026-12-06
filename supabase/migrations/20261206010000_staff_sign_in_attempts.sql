-- Sign-in lock for staff and reps (lib/signInLock.ts, /api/auth/sign-in).
-- One row per email that has had a wrong password typed on the FMG sign-in
-- page: how many in a row, and until when sign-in is locked. Ten wrong in a
-- row locks it for 30 minutes. A correct sign-in or a password reset clears it.
create table if not exists staff_sign_in_attempts (
  email text primary key,
  failed int not null default 0,
  last_failed_at timestamptz,
  locked_until timestamptz
);

comment on table staff_sign_in_attempts is
  'Wrong-password count and lock per staff/rep email. Service-role only; RLS on with no policies.';

alter table staff_sign_in_attempts enable row level security;

-- Count one wrong password, in a single statement so two at once can't both
-- slip under the limit. A lock that has run out starts the count again at 1.
create or replace function staff_sign_in_failed(p_email text, p_max int, p_lock_minutes int)
returns table (failed int, locked_until timestamptz)
language sql
security definer
set search_path = public
as $$
  insert into staff_sign_in_attempts as a (email, failed, last_failed_at, locked_until)
  values (lower(p_email), 1, now(), null)
  on conflict (email) do update set
    failed = case when a.locked_until is not null and a.locked_until <= now() then 1 else a.failed + 1 end,
    last_failed_at = now(),
    locked_until = case
      when (case when a.locked_until is not null and a.locked_until <= now() then 1 else a.failed + 1 end) >= p_max
        then now() + make_interval(mins => p_lock_minutes)
      else null
    end
  returning a.failed, a.locked_until;
$$;

revoke all on function staff_sign_in_failed(text, int, int) from public, anon, authenticated;
grant execute on function staff_sign_in_failed(text, int, int) to service_role;
