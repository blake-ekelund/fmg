-- Server-only. No browser grants or table policies. Store the keypair as one
-- authenticated ciphertext. A retired key cannot be used to resume a job.
create table public.higgsfield_connections (
  slot text primary key,
  tag uuid not null default gen_random_uuid(),
  key_box text not null,
  daily_limit integer not null check (daily_limit between 1 and 10000),
  updated_by uuid not null,
  updated_at timestamptz not null default now()
);
create table public.higgsfield_jobs (
  id uuid primary key,
  actor uuid not null,
  slot text not null,
  tag uuid not null,
  created_at timestamptz not null default now(),
  usage_day date not null default (now() at time zone 'UTC')::date,
  stage text not null check(stage in ('prepare','submit','poll','ready','closed','failed')),
  content text
);
create index higgsfield_usage on public.higgsfield_jobs(slot,usage_day);
create unique index higgsfield_one_open on public.higgsfield_jobs(actor)
  where stage not in ('closed','failed');

alter table public.higgsfield_connections enable row level security;
alter table public.higgsfield_jobs enable row level security;
revoke all on public.higgsfield_connections, public.higgsfield_jobs from public, anon, authenticated;
grant select,insert,update,delete on public.higgsfield_connections to service_role;
grant select,insert,update on public.higgsfield_jobs to service_role;

-- Lock the actor and the chosen billing slot. Concurrent tabs and two staff
-- members sharing the last daily request cannot reserve a second generation.
create function public.reserve_higgsfield_image(
  p_actor uuid, p_slot text, p_tag uuid, p_id uuid, p_content text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  max_requests integer;
  current_slot text;
  current_tag uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended('higgsfield:' || p_actor::text,0));
  if exists (select 1 from public.higgsfield_jobs where id=p_id and actor=p_actor) then
    return 'existing';
  end if;
  if exists (select 1 from public.higgsfield_jobs where actor=p_actor and stage not in ('closed','failed')) then
    return 'busy';
  end if;
  select slot, tag, daily_limit into current_slot,current_tag,max_requests
    from public.higgsfield_connections where slot in (p_actor::text,'team')
    order by (slot=p_actor::text) desc limit 1 for update;
  if current_slot is null or current_slot is distinct from p_slot or current_tag is distinct from p_tag then
    return 'changed';
  end if;
  if (select count(*) from public.higgsfield_jobs where slot=p_slot and usage_day=(now() at time zone 'UTC')::date) >= max_requests then
    return 'limit';
  end if;
  insert into public.higgsfield_jobs (id,actor,slot,tag,stage,content)
    values (p_id,p_actor,p_slot,p_tag,'prepare',p_content);
  return 'reserved';
end;
$$;
revoke all on function public.reserve_higgsfield_image(uuid,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_higgsfield_image(uuid,text,uuid,uuid,text) to service_role;
