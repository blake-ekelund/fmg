-- Apply after the enrollment screens are live. These helpers protect the
-- existing staff-only data policies. Signing in, reading one's own profile
-- and setting up MFA do not require access to any staff data.
create or replace function public.auth_is_internal() returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce((select auth.jwt()->>'aal')='aal2',false)
    and exists (
      select 1 from public.profiles p
      join public.staff_password_state s on s.user_id=p.id
      where p.id=(select auth.uid())
        and p.access in ('owner','admin','user','sales','marketing','investor','operations')
        and nullif(trim(p.first_name),'') is not null
        and not s.requires_reset
        and s.changed_at > now()-interval '365 days'
        and s.changed_at <= now()+interval '1 minute'
        and exists(select 1 from auth.mfa_factors f where f.user_id=p.id and f.status='verified' and f.factor_type='totp')
    );
$$;
revoke all on function public.auth_is_internal() from public,anon;
grant execute on function public.auth_is_internal() to authenticated;

create or replace function public.auth_is_admin() returns boolean
language sql stable security definer set search_path='' as $$
  select public.auth_is_internal()
    and exists(select 1 from public.profiles where id=(select auth.uid()) and access in ('owner','admin'));
$$;
revoke all on function public.auth_is_admin() from public,anon;
grant execute on function public.auth_is_admin() to authenticated;