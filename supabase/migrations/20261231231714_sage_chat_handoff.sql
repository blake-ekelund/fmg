-- A receipt contains references only. Neither private chat text nor a recap
-- is copied to a shared project unless the viewer selects a field to save.
create table public.fmg_chat_handoffs (
  actor uuid not null,
  request_id uuid not null,
  source_id uuid not null,
  signature text not null,
  receipt jsonb not null,
  created_at timestamptz not null default now(),
  primary key(actor,request_id)
);
create index fmg_chat_handoffs_source on public.fmg_chat_handoffs(source_id);
alter table public.fmg_chat_handoffs enable row level security;
revoke all on public.fmg_chat_handoffs from public,anon,authenticated;
grant select,insert on public.fmg_chat_handoffs to service_role;

create function public.fmg_chat_handoff(p_actor uuid,p_request uuid,p_signature text,
  p_source uuid,p_kind text,p_data jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  account public.profiles; prior public.fmg_chat_handoffs;
  old public.fmg_projects; room public.fmg_chat_rooms;
  pid uuid:=(p_data->>'project_id')::uuid;
  did uuid:=(p_data->>'design_id')::uuid;
  tid uuid; task_ids uuid[]:='{}'; step jsonb; result jsonb;
begin
  select * into account from public.profiles where id=p_actor;
  if not found or coalesce(account.access::text,'') not in ('owner','admin','marketing','operations','user','sales')
    then raise exception 'Access changed'; end if;
  if (did is not null or p_data?'design') and account.access not in ('owner','admin','marketing')
    then raise exception 'Access changed'; end if;

  -- Concurrent requests for the same conversation serialize before deduplication.
  perform pg_advisory_xact_lock(hashtextextended(p_source::text,4371));
  if p_kind='room' then
    select * into room from public.fmg_chat_rooms where id=p_source for share;
    if not found or (room.kind<>'board' and not p_actor=any(room.members)) then raise exception 'Access changed'; end if;
    if room.kind='group' and room.group_version is distinct from (p_data->>'group_version')::int then raise exception 'Access changed'; end if;
  elsif p_kind='ticket' then
    perform 1 from public.support_conversations where id=p_source and status<>'closed' for share;
    if not found then raise exception 'Access changed'; end if;
  elsif p_kind='sage' then
    perform 1 from public.fmg_sage_direct where id=p_source and user_id=p_actor for share;
    if not found then raise exception 'Access changed'; end if;
  else raise exception 'Access changed'; end if;

  select * into prior from public.fmg_chat_handoffs where actor=p_actor and request_id=p_request;
  if found then
    if prior.signature<>p_signature or prior.source_id<>p_source then raise exception 'Request changed'; end if;
    return prior.receipt;
  end if;
  if p_data?'project' then
    perform pg_advisory_xact_lock(hashtextextended(lower(trim(p_data#>>'{project,name}')),4372));
    if exists(select 1 from public.fmg_projects where lower(trim(name))=lower(trim(p_data#>>'{project,name}'))
      and status not in ('done','archived')) then raise exception 'Project exists'; end if;
    pid:=public.fmg_project_change(p_actor,p_data->'project',true);
  elsif pid is not null then
    select * into old from public.fmg_projects where id=pid for update;
    if not found or old.status in ('archived','done') or old.revision is distinct from (p_data->>'revision')::int
      then raise exception 'Project changed'; end if;
  end if;
  for step in select value from jsonb_array_elements(p_data->'tasks') loop
    if exists(select 1 from public.tasks t where lower(trim(t.name))=lower(trim(step->>'name')) and
      (t.id=any(task_ids) or exists(select 1 from public.fmg_chat_handoffs h
        where h.source_id=p_source and (h.receipt->'tasks') ? t.id::text)
        or exists(select 1 from public.fmg_project_tasks l where l.task_id=t.id and l.project_id=pid and not t.completed)))
      then raise exception 'Task exists'; end if;
    insert into public.tasks(name,description,owner,priority,due_date,created_by,completed,status)
      values(step->>'name',step->>'description',step->>'owner',step->>'priority',(step->>'due_date')::date,p_actor,false,'todo')
      returning id into tid;
    task_ids:=array_append(task_ids,tid);
    if pid is not null then
      perform public.fmg_project_change(p_actor,jsonb_build_object('action','link_task','project_id',pid,'task_id',tid),true);
    end if;
  end loop;
  if p_data?'note' then
    perform public.fmg_project_change(p_actor,jsonb_build_object('action','note','project_id',pid,'note',p_data->>'note'),true);
  end if;
  if p_data?'design' then
    perform pg_advisory_xact_lock(hashtextextended(lower(trim(p_data#>>'{design,name}')),4373));
    if exists(select 1 from public.fmg_studio_cards where lower(trim(name))=lower(trim(p_data#>>'{design,name}'))
      and brand=p_data#>>'{design,brand}' and stage not in ('trash','archived')) then raise exception 'Design exists'; end if;
    did:=gen_random_uuid();
    insert into public.fmg_studio_versions(id,revision,design,stage,action,note,actor_id,actor,sage)
      values(did,1,p_data->'design','draft','save','Started from Chat',p_actor,coalesce(account.first_name,'FMG staff'),true);
  end if;
  if did is not null and pid is not null then
    perform public.fmg_project_change(p_actor,jsonb_build_object('action','link_design','project_id',pid,'design_id',did),true);
  end if;
  result:=jsonb_build_object('project',pid,'design',did,'tasks',task_ids);
  insert into public.fmg_chat_handoffs(actor,request_id,source_id,signature,receipt) values(p_actor,p_request,p_source,p_signature,result);
  return result;
end; $$;
revoke execute on function public.fmg_chat_handoff(uuid,uuid,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.fmg_chat_handoff(uuid,uuid,text,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
