-- Staff chat is served only by /api/chat after the staff + MFA checks.
-- Membership is fixed. A board has no member list and is visible to all staff.
create table public.fmg_chat_rooms (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('board','direct','group')),
  title text not null default '' check (length(title) <= 72),
  description text not null default '' check (length(description) <= 240),
  members uuid[] not null default '{}',
  creator uuid,
  request_id uuid,
  created_at timestamptz not null default now(),
  unique (creator,request_id),
  check ((kind = 'board' and cardinality(members)=0 and btrim(title)<>'')
    or (kind in ('direct','group') and creator is not null and creator=any(members)
        and ((kind='direct' and cardinality(members)=2 and members[1]<members[2])
          or (kind='group' and cardinality(members)>=3 and btrim(title)<>''))))
);
create unique index fmg_chat_direct_pair on public.fmg_chat_rooms (members) where kind='direct';
create unique index fmg_chat_board_title on public.fmg_chat_rooms (lower(btrim(title))) where kind='board';
insert into public.fmg_chat_rooms(kind,title,description) values ('board','General','Team updates, quick questions and announcements for everyone at FMG.');

create table public.fmg_chat_messages (
  id bigint generated always as identity primary key,
  room_id uuid not null references public.fmg_chat_rooms(id),
  author uuid not null,
  body text not null check (length(btrim(body)) between 1 and 5000),
  sage boolean not null default false,
  reply_to bigint,
  request_id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  unique (author,request_id),
  unique (room_id,id),
  foreign key (room_id,reply_to) references public.fmg_chat_messages(room_id,id)
);
create table public.fmg_chat_presence (
  person uuid primary key,
  signal uuid not null default gen_random_uuid(),
  seen_at timestamptz not null default now()
);
create table public.fmg_chat_reads (
  person uuid not null,
  room_id uuid not null,
  last_read bigint not null,
  primary key (person,room_id),
  foreign key (room_id,last_read) references public.fmg_chat_messages(room_id,id)
);
-- Private previews expire quickly. The saved response is the only text that
-- may be posted under Sage's name. Its id also deduplicates post retries.
create table public.fmg_chat_previews (
  id uuid primary key default gen_random_uuid(),
  person uuid not null,
  room_id uuid not null references public.fmg_chat_rooms(id),
  reply_to bigint,
  body text check (length(body) between 1 and 5000),
  created_at timestamptz not null default now(),
  foreign key (room_id,reply_to) references public.fmg_chat_messages(room_id,id)
);
create index fmg_chat_preview_age on public.fmg_chat_previews(created_at);

alter table public.fmg_chat_rooms enable row level security;
alter table public.fmg_chat_messages enable row level security;
alter table public.fmg_chat_reads enable row level security;
alter table public.fmg_chat_presence enable row level security;
alter table public.fmg_chat_previews enable row level security;
revoke all on public.fmg_chat_rooms, public.fmg_chat_messages, public.fmg_chat_reads,
  public.fmg_chat_presence, public.fmg_chat_previews from public,anon,authenticated,service_role;
grant select,insert on public.fmg_chat_rooms, public.fmg_chat_messages to service_role;
grant select,insert,update on public.fmg_chat_reads, public.fmg_chat_presence to service_role;
grant select,insert,update,delete on public.fmg_chat_previews to service_role;
revoke all on sequence public.fmg_chat_messages_id_seq from public,anon,authenticated;
grant usage on sequence public.fmg_chat_messages_id_seq to service_role;

-- A user-specific wakeup has no message, room, name, presence or membership data.
-- A fresh authorized read handles the notification. A dropped ping is harmless.
create function public.fmg_chat_wake() returns trigger
language plpgsql security invoker set search_path='' as $$
declare room public.fmg_chat_rooms; dest uuid;
begin
  if tg_table_name='fmg_chat_messages' then
    select * into room from public.fmg_chat_rooms where id=new.room_id;
  else
    room := new;
  end if;
  for dest in select p.signal from public.fmg_chat_presence p
    where p.seen_at > now() - interval '2 minutes'
      and (room.kind='board' or p.person=any(room.members))
  loop
    perform realtime.send('{}'::jsonb,'refresh','fmg-inbox:'||dest::text,false);
  end loop;
  return new;
exception when others then
  raise warning 'Chat notification unavailable';
  return new;
end;
$$;
revoke execute on function public.fmg_chat_wake() from public,anon,authenticated;
grant execute on function public.fmg_chat_wake() to service_role;
create trigger fmg_chat_room_notify after insert on public.fmg_chat_rooms for each row execute function public.fmg_chat_wake();
create trigger fmg_chat_post_notify after insert on public.fmg_chat_messages for each row execute function public.fmg_chat_wake();

-- Online presence and unread counts for the signed-in account, including
-- when it is on a different page. Messages never leave the room endpoint.
create function public.fmg_chat_inbox(p_actor uuid, p_read_room uuid default null, p_read_id bigint default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare my_signal uuid; result jsonb;
begin
  if not exists (select 1 from public.profiles where id=p_actor and nullif(trim(first_name),'') is not null
    and access in ('owner','admin','marketing','operations','user','sales')) then
    raise exception 'Not an eligible team member';
  end if;
  insert into public.fmg_chat_presence (person,seen_at) values(p_actor,now())
  on conflict(person) do update set seen_at=excluded.seen_at returning signal into my_signal;

  if p_read_room is not null and p_read_id is not null then
    insert into public.fmg_chat_reads(person,room_id,last_read)
    select p_actor,r.id,m.id from public.fmg_chat_rooms r join public.fmg_chat_messages m on m.room_id=r.id
    where r.id=p_read_room and m.id=p_read_id and (r.kind='board' or p_actor=any(r.members))
    on conflict(person,room_id) do update set last_read=greatest(excluded.last_read,public.fmg_chat_reads.last_read);
  end if;

  select jsonb_build_object('me',p_actor,'signal',my_signal,
    'people',coalesce((select jsonb_agg(jsonb_build_object(
      'id',p.id,'name',trim(p.first_name),'online',coalesce(h.seen_at>now()-interval '85 seconds',false)
    ) order by lower(p.first_name),p.id)
    from public.profiles p left join public.fmg_chat_presence h on h.person=p.id
    where nullif(trim(p.first_name),'') is not null and p.access in ('owner','admin','marketing','operations','user','sales')), '[]'::jsonb),
    'rooms',coalesce((select jsonb_agg(jsonb_build_object(
      'id',r.id,'kind',r.kind,'title',r.title,'description',r.description,'members',r.members,
      'last',last_msg.id,'unread',u.total
    ) order by coalesce(last_msg.created_at,r.created_at) desc,r.id)
    from public.fmg_chat_rooms r
    left join public.fmg_chat_reads seen on seen.room_id=r.id and seen.person=p_actor
    left join lateral (select m.id,m.created_at from public.fmg_chat_messages m
      where m.room_id=r.id order by m.id desc limit 1) last_msg on true
    cross join lateral (select count(*) total from public.fmg_chat_messages m
      where m.room_id=r.id and m.id>coalesce(seen.last_read,0) and (m.author<>p_actor or m.sage)) u
    where r.kind='board' or p_actor=any(r.members)), '[]'::jsonb)) into result;
  return result;
end;
$$;
revoke execute on function public.fmg_chat_inbox(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.fmg_chat_inbox(uuid,uuid,bigint) to service_role;

-- Reserve a short-lived Sage preview atomically before calling the model.
create function public.fmg_chat_reserve(p_actor uuid, p_room uuid, p_reply bigint)
returns uuid language plpgsql security invoker set search_path='' as $$
declare reserved uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,17));
  if not exists(select 1 from public.fmg_chat_rooms where id=p_room and kind='board') then
    raise exception 'A board is required';
  end if;
  delete from public.fmg_chat_previews where created_at < now()-interval '15 minutes';
  if (select count(*) from public.fmg_chat_previews where person=p_actor)>=12 then return null; end if;
  insert into public.fmg_chat_previews(person,room_id,reply_to) values(p_actor,p_room,p_reply) returning id into reserved;
  return reserved;
end;
$$;
revoke execute on function public.fmg_chat_reserve(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.fmg_chat_reserve(uuid,uuid,bigint) to service_role;
