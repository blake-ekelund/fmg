-- Keep historical room watermarks as a baseline. Future reads acknowledge
-- exact visible messages, including replies that only appear in a thread.
create table public.fmg_chat_seen (
  person uuid not null references public.profiles(id) on delete cascade,
  message bigint not null references public.fmg_chat_messages(id) on delete cascade,
  primary key(person,message)
);
create index fmg_chat_seen_message_idx on public.fmg_chat_seen(message);
alter table public.fmg_chat_seen enable row level security;
revoke all on public.fmg_chat_seen from public, anon, authenticated;
grant select,insert on public.fmg_chat_seen to service_role;

alter table public.fmg_chat_rooms add column group_version integer not null default 0;
-- Keep a group's identity and history when departures take it below three.
alter table public.fmg_chat_rooms drop constraint fmg_chat_rooms_check,
 add constraint fmg_chat_rooms_check check (
   (kind='board' and cardinality(members)=0 and btrim(title)<>'')
   or (creator is not null and creator=any(members) and (
     (kind='direct' and ((cardinality(members)=1 and members[1]=creator)
                       or (cardinality(members)=2 and members[1]<members[2])))
     or (kind='group' and cardinality(members)>=1 and btrim(title)<>'')
   ))
 );
grant update(title,members,creator,group_version,revision) on public.fmg_chat_rooms to service_role;
alter table public.fmg_chat_messages add column group_version integer not null default 0;

create function public.fmg_group_sender() returns trigger
language plpgsql security invoker set search_path='' as $$
declare r public.fmg_chat_rooms;
begin
  select * into r from public.fmg_chat_rooms where id=new.room_id and kind='group' for update;
  if found and (not new.author=any(r.members) or new.group_version<>r.group_version) then
    raise exception 'Group membership changed' using errcode='P4001';
  end if;
  return new;
end; $$;
revoke execute on function public.fmg_group_sender() from public,anon,authenticated;
grant execute on function public.fmg_group_sender() to service_role;
create trigger fmg_group_sender before insert on public.fmg_chat_messages
 for each row execute function public.fmg_group_sender();

create or replace function public.fmg_chat_inbox(p_actor uuid, p_read_room uuid default null, p_read_id bigint default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare my_signal uuid; result jsonb;
begin
  if not exists (select 1 from public.profiles where id=p_actor and nullif(trim(first_name),'') is not null
    and access in ('owner','admin','marketing','operations','user','sales')) then
    raise exception 'Not an eligible team member';
  end if;
  insert into public.fmg_chat_presence (person,seen_at) values(p_actor,now())
  on conflict(person) do update set seen_at=excluded.seen_at returning signal into my_signal;

  -- Old clients may acknowledge the one displayed message, never an entire room.
  if p_read_room is not null and p_read_id is not null then
    insert into public.fmg_chat_seen(person,message)
      select p_actor,m.id from public.fmg_chat_messages m join public.fmg_chat_rooms r on m.room_id=r.id
      where m.room_id=p_read_room and m.id=p_read_id and not m.thread_only
      and (r.kind='board' or p_actor=any(r.members)) on conflict do nothing;
  end if;

  select jsonb_build_object('me',p_actor,'signal',my_signal,
    'people',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'name',trim(p.first_name),'avatar',case when p.avatar_url like 'https://vxisjubwezhxfxocoawk.supabase.co/storage/v1/object/public/email-assets/avatars/%' then p.avatar_url end,'online',coalesce(h.seen_at>now()-interval '85 seconds',false),
      'availability',case when expired then 'online' else coalesce(h.availability,'online') end,
      'note',case when expired then '' else coalesce(h.status_note,'') end,
      'returnOn',case when expired then null else h.return_on end
    ) order by lower(p.first_name),p.id)
    from public.profiles p left join public.fmg_chat_presence h on h.person=p.id
    cross join lateral (select h.return_on <= (now() at time zone 'America/Chicago')::date as expired) expiry
    where nullif(trim(p.first_name),'') is not null and p.access in ('owner','admin','marketing','operations','user','sales')), '[]'::jsonb),
    'rooms',coalesce((select jsonb_agg(jsonb_build_object(
      'id',r.id,'kind',r.kind,'title',r.title,'description',r.description,'members',r.members,
      'creator',r.creator,'groupVersion',r.group_version,'unreadIds',u.ids,
      'revision',r.revision,'last',last_msg.id,'unread',u.total,'mentions',u.mentions
    ) order by coalesce(last_msg.created_at,r.created_at) desc,r.id)
    from public.fmg_chat_rooms r
    left join public.fmg_chat_reads seen on seen.room_id=r.id and seen.person=p_actor
    left join lateral (select m.id,m.created_at from public.fmg_chat_messages m
      where m.room_id=r.id order by m.id desc limit 1) last_msg on true
    cross join lateral (select count(*) total, coalesce(array_agg(m.id order by m.id),'{}') ids, count(*) filter(where p_actor=any(m.mentions)) mentions from public.fmg_chat_messages m
      where m.room_id=r.id and m.id>coalesce(seen.last_read,0) and (m.author<>p_actor or m.sage)
      and not exists(select 1 from public.fmg_chat_seen s where s.person=p_actor and s.message=m.id)) u
    where r.kind='board' or p_actor=any(r.members)), '[]'::jsonb)) into result;
  return result;
end;
$$;
revoke execute on function public.fmg_chat_inbox(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.fmg_chat_inbox(uuid,uuid,bigint) to service_role;

create function public.fmg_chat_ack(p_actor uuid, p_room uuid, p_ids bigint[]) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin
  if cardinality(p_ids)>100 then raise exception 'Read batch too large'; end if;
  insert into public.fmg_chat_seen(person,message)
    select p_actor,m.id from public.fmg_chat_messages m join public.fmg_chat_rooms r on m.room_id=r.id
    where m.room_id=p_room and m.id=any(p_ids) and (m.author<>p_actor or m.sage)
    and (r.kind='board' or p_actor=any(r.members)) on conflict do nothing;
  return public.fmg_chat_inbox(p_actor);
end; $$;
revoke execute on function public.fmg_chat_ack(uuid,uuid,bigint[]) from public,anon,authenticated;
grant execute on function public.fmg_chat_ack(uuid,uuid,bigint[]) to service_role;

create function public.fmg_chat_group(p_actor uuid, p_room uuid, p_version integer,
  p_leave boolean, p_name text, p_members uuid[], p_owner uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.fmg_chat_rooms; dest uuid; roster uuid[];
begin
  select * into r from public.fmg_chat_rooms where id=p_room and kind='group' for update;
  if not found or not p_actor=any(r.members) or not exists (
    select 1 from public.profiles where id=p_actor and nullif(trim(first_name),'') is not null
      and access in ('owner','admin','marketing','operations','user','sales')
  ) then return '{"error":"denied"}'; end if;
  if p_version is distinct from r.group_version then return '{"error":"changed"}'; end if;
  if p_leave then
    if p_actor=r.creator then return '{"error":"transfer"}'; end if;
    p_members:=array_remove(r.members,p_actor); p_owner:=r.creator; p_name:=r.title;
  elsif r.creator<>p_actor then return '{"error":"denied"}';
  end if;
  select array_agg(distinct m order by m) into roster from unnest(p_members) m where m is not null;
  if nullif(btrim(p_name),'') is null or char_length(p_name)>72 or roster is null
    or p_owner is null or not p_owner=any(roster) or not p_owner=any(r.members)
    or (not p_leave and not p_actor=any(roster))
    or exists(select 1 from unnest(roster) m where (m=p_owner or not m=any(r.members)) and not exists (
      select 1 from public.profiles where id=m and nullif(trim(first_name),'') is not null
        and access in ('owner','admin','marketing','operations','user','sales')
    )) then return '{"error":"invalid"}'; end if;
  update public.fmg_chat_rooms set title=btrim(p_name),members=roster,creator=p_owner,
    group_version=group_version+1,revision=revision+1 where id=p_room;
  -- The revision trigger wakes the new roster. Also invalidate removed viewers.
  begin
    for dest in select signal from public.fmg_chat_presence
      where person=any(r.members) and not person=any(roster)
    loop perform realtime.send('{}'::jsonb,'refresh','fmg-inbox:'||dest::text,false); end loop;
  exception when others then raise warning 'Group refresh unavailable'; end;
  return '{"ok":true}';
end; $$;
revoke execute on function public.fmg_chat_group(uuid,uuid,integer,boolean,text,uuid[],uuid) from public,anon,authenticated;
grant execute on function public.fmg_chat_group(uuid,uuid,integer,boolean,text,uuid[],uuid) to service_role;

-- Reply, ownership and resolution changes share one ticket lock. Retries
-- match the original message before checking the now-advanced version.
alter table public.support_conversations add column reply_version bigint not null default 0;
create function public.fmg_ticket_changed() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
  if (old.status,old.assigned_to,old.last_message_at) is distinct from
     (new.status,new.assigned_to,new.last_message_at) then
    new.reply_version:=old.reply_version+1;
  end if;
  return new;
end; $$;
revoke execute on function public.fmg_ticket_changed() from public,anon,authenticated;
grant execute on function public.fmg_ticket_changed() to service_role;
create trigger fmg_ticket_changed before update of status,assigned_to,last_message_at on public.support_conversations
 for each row execute function public.fmg_ticket_changed();

create function public.fmg_ticket_action(p_ticket uuid,p_actor uuid,p_action text,p_version bigint,
  p_request uuid,p_text text,p_name text,p_status text,p_take_from uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  t public.support_conversations; prior public.support_messages;
  posting boolean:=p_action in ('reply','check_resolved');
  kind_tag text:=case when p_action='check_resolved' then 'resolution_check' end;
  next_status text;
begin
  select * into t from public.support_conversations where id=p_ticket for update;
  if not found then return '{"error":"missing"}'; end if;
  if posting then
    if p_request is null or nullif(trim(p_text),'') is null or length(p_text)>4000 then return '{"error":"invalid"}'; end if;
    select * into prior from public.support_messages where id=p_request;
    if found then
      if prior.conversation_id=p_ticket and prior.author_id=p_actor and prior.role='agent'
        and prior.content=p_text and prior.kind is not distinct from kind_tag then
        return jsonb_build_object('ok',true,'replayed',true,'status',t.status);
      end if;
      return '{"error":"changed"}';
    end if;
  end if;
  if t.status='closed' and p_action<>'claim' then return '{"error":"closed"}'; end if;
  if t.reply_version is distinct from p_version then return '{"error":"changed"}'; end if;
  if t.assigned_to is not null and t.assigned_to<>p_actor and
     (p_action<>'claim' or p_take_from is distinct from t.assigned_to) then return '{"error":"assigned"}'; end if;
  if p_action='status' and p_status in ('bot','needs_human','closed') then
    next_status:=p_status;
  elsif posting or p_action='claim' then
    next_status:='human';
  else return '{"error":"invalid"}'; end if;

  -- A default resolution question may be submitted without a typed draft.
  -- A retry from a newly opened tab must not send a second question.
  if p_action='check_resolved' and t.customer_resolved is null and
    (select kind from public.support_messages where conversation_id=p_ticket
      and role in ('agent','user','assistant') order by seq desc limit 1)='resolution_check' then
    return '{"error":"pending"}';
  end if;
  if posting then
    insert into public.support_messages(id,conversation_id,role,content,author_id,author_name,kind)
      values(p_request,p_ticket,'agent',p_text,p_actor,p_name,kind_tag);
  elsif p_action='status' then
    insert into public.support_messages(conversation_id,role,content,author_id,author_name)
      values(p_ticket,'system',case next_status when 'bot' then 'Handed back to the concierge.'
        when 'closed' then 'Conversation closed.' else 'Status set to needs_human.' end,p_actor,p_name);
  end if;
  update public.support_conversations set status=next_status,
    assigned_to=case when next_status='human' then p_actor end,
    agent_unread=case when next_status='human' then false else agent_unread end,
    last_message_at=case when posting then now() else last_message_at end,
    resolved_at=case when next_status='closed' then now() end,
    resolved_by=case when next_status='closed' then 'agent' end,
    resolution=case when next_status='closed' then nullif(left(trim(p_text),300),'') end,
    csat_agent_id=case when kind_tag is not null then p_actor else csat_agent_id end,
    customer_resolved=case when kind_tag is not null then null else customer_resolved end,
    reply_version=t.reply_version+1 where id=p_ticket;
  if not found then raise exception 'Unable to update ticket'; end if;
  return jsonb_build_object('ok',true,'status',next_status);
end; $$;
revoke execute on function public.fmg_ticket_action(uuid,uuid,text,bigint,uuid,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.fmg_ticket_action(uuid,uuid,text,bigint,uuid,text,text,text,uuid) to service_role;
