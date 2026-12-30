-- Reserve a complete set under the same actor/connection locks as single images.
-- Each variation retains its own idempotency key, usage row, status and private photo.
alter table public.higgsfield_jobs
  add column batch_id uuid,
  add column batch_position smallint not null default 1,
  add constraint higgsfield_position check (
    (batch_id is null and batch_position = 1)
    or (batch_id is not null and batch_position between 1 and 10 and (batch_position = 1) = (id = batch_id))
  );
create unique index higgsfield_batch_member on public.higgsfield_jobs(batch_id,batch_position) where batch_id is not null;
create unique index higgsfield_one_open_position on public.higgsfield_jobs(actor,batch_position)
  where stage not in ('closed','failed');
drop index public.higgsfield_one_open;

create function public.reserve_higgsfield_batch(
  p_actor uuid, p_slot text, p_tag uuid, p_id uuid, p_content text, p_count integer, p_title text
) returns text language plpgsql security invoker set search_path = '' as $$
declare
  max_requests integer;
  current_slot text;
  current_tag uuid;
begin
  if p_count is null or p_count not between 1 and 10 or p_content is null then return 'invalid'; end if;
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
  if (select count(*) from public.higgsfield_jobs where slot=p_slot and usage_day=(now() at time zone 'UTC')::date) + p_count > max_requests then
    return 'limit';
  end if;
  insert into public.higgsfield_jobs (id,actor,slot,tag,stage,content,batch_id,batch_position,ai_title)
    select case when n=1 then p_id else gen_random_uuid() end, p_actor,p_slot,p_tag,'prepare',
           case when n=1 then p_content end, case when p_count>1 then p_id end, n,
           case when p_count>1 then left(coalesce(nullif(btrim(p_title),''),'Higgsfield'),125) || ' · ' || n || ' of ' || p_count end
      from generate_series(1,p_count) as n;
  return 'reserved';
end;
$$;
revoke all on function public.reserve_higgsfield_batch(uuid,text,uuid,uuid,text,integer,text) from public,anon,authenticated;
grant execute on function public.reserve_higgsfield_batch(uuid,text,uuid,uuid,text,integer,text) to service_role;

-- Retain the old call signature for single images and older portal deployments.
create or replace function public.reserve_higgsfield_image(
  p_actor uuid, p_slot text, p_tag uuid, p_id uuid, p_content text
) returns text language sql security invoker set search_path = '' as $$
  select public.reserve_higgsfield_batch(p_actor,p_slot,p_tag,p_id,p_content,1,null)
$$;
revoke all on function public.reserve_higgsfield_image(uuid,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.reserve_higgsfield_image(uuid,text,uuid,uuid,text) to service_role;
