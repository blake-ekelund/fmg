-- Access is confined to FMG's staff-checked server routes. Pinning is
-- shared only within the source conversation. A save belongs to one person.
create table public.fmg_chat_marks (
 id uuid primary key default gen_random_uuid(),
 message bigint references public.fmg_chat_messages(id) on delete cascade,
 support_message uuid references public.support_messages(id) on delete cascade,
 actor uuid not null, kind text not null check(kind in ('pin','save')),
 created_at timestamptz not null default now(),
 check(num_nonnulls(message,support_message)=1)
);
create unique index fmg_chat_marks_owner on public.fmg_chat_marks
 (coalesce(message::text,support_message::text),kind,(case when kind='save' then actor end)) nulls not distinct;
create index fmg_chat_marks_message on public.fmg_chat_marks(message);
create index fmg_chat_marks_support on public.fmg_chat_marks(support_message);
alter table public.fmg_chat_marks enable row level security;
revoke all on public.fmg_chat_marks from public,anon,authenticated,service_role;
grant select,insert,delete on public.fmg_chat_marks to service_role;

create function public.fmg_chat_pin_change() returns trigger
language plpgsql security invoker set search_path='' as $$
declare mark public.fmg_chat_marks;
begin
 if tg_op='DELETE' then mark:=old; else mark:=new; end if;
 if mark.kind='pin' and mark.message is not null then
   update public.fmg_chat_rooms set revision=revision+1
   where id=(select room_id from public.fmg_chat_messages where id=mark.message);
 end if;
 return null;
end;
$$;
revoke execute on function public.fmg_chat_pin_change() from public,anon,authenticated;
grant execute on function public.fmg_chat_pin_change() to service_role;
create trigger fmg_chat_pin_changed after insert or delete on public.fmg_chat_marks
 for each row execute function public.fmg_chat_pin_change();

alter table public.fmg_chat_messages add column mentions uuid[] not null default '{}',
 add column thread_only boolean not null default false;
alter table public.support_messages add column team_mentions uuid[] not null default '{}';
create index fmg_chat_parent on public.fmg_chat_messages(room_id,reply_to) where reply_to is not null;

-- Resolve names when text is saved or edited. Never trust supplied ids,
-- invite people, process customer-facing text or send notifications.
create function public.fmg_chat_match_mentions() returns trigger
language plpgsql security invoker set search_path='' as $$
declare content_text text; allowed uuid[]; tagged uuid[];
begin
 if tg_table_name='fmg_chat_messages' then
   content_text:=case when new.sage then '' else new.body end;
   select case when kind='board' then null else members end into allowed
   from public.fmg_chat_rooms where id=new.room_id;
 else
   if new.role<>'note' then new.team_mentions:='{}'; return new; end if;
   content_text:=new.content;
 end if;
 select coalesce(array_agg(distinct p.id),'{}') into tagged
 from public.profiles p join regexp_matches(content_text,'(?:^|[[:space:](])@([[:alnum:]_''-]+)(?=$|[[:space:],.!?:;)])','g') tag
 on lower(trim(p.first_name))=lower(tag[1])
 where (allowed is null or p.id=any(allowed)) and p.access in ('owner','admin','marketing','operations','user','sales');
 if tg_table_name='fmg_chat_messages' then new.mentions:=tagged; else new.team_mentions:=tagged; end if;
 return new;
end;
$$;
revoke execute on function public.fmg_chat_match_mentions() from public,anon,authenticated;
grant execute on function public.fmg_chat_match_mentions() to service_role;
create trigger fmg_chat_mentions before insert or update of body on public.fmg_chat_messages
 for each row execute function public.fmg_chat_match_mentions();
create trigger fmg_chat_note_mentions before insert or update of content on public.support_messages
 for each row when (new.role='note') execute function public.fmg_chat_match_mentions();

-- Resolve an arbitrary reply or original back to its complete discussion.
-- A deleted parent leaves its independent replies as new roots.
create function public.fmg_chat_thread(p_actor uuid,p_room uuid,p_message bigint)
returns bigint[] language sql stable security invoker set search_path='' as $$
 with recursive ancestors as (
   select m.id,m.reply_to from public.fmg_chat_messages m join public.fmg_chat_rooms r on r.id=m.room_id
   where r.id=p_room and m.id=p_message and (r.kind='board' or p_actor=any(r.members))
   union
   select m.id,m.reply_to from ancestors a join public.fmg_chat_messages m on m.id=a.reply_to and m.room_id=p_room
 ), replies as (
   select id from ancestors where reply_to is null
   union
   select m.id from replies r join public.fmg_chat_messages m on m.reply_to=r.id and m.room_id=p_room
 )
 select coalesce(array_agg(id order by id),'{}') from replies;
$$;
revoke execute on function public.fmg_chat_thread(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.fmg_chat_thread(uuid,uuid,bigint) to service_role;

-- Private editable working copies. Shared approval state lives in Studio.
create table public.fmg_chat_projects (
 id uuid primary key, actor uuid not null, room_id uuid not null references public.fmg_chat_rooms(id),
 part text not null, draft jsonb not null check(jsonb_typeof(draft)='object' and octet_length(draft::text)<50000),
 revision integer not null default 1, updated_at timestamptz not null default now()
);
create index fmg_chat_projects_owner on public.fmg_chat_projects(actor,room_id,updated_at desc);
alter table public.fmg_chat_projects enable row level security;
revoke all on public.fmg_chat_projects from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.fmg_chat_projects to service_role;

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

  if p_read_room is not null and p_read_id is not null then
    insert into public.fmg_chat_reads(person,room_id,last_read)
    select p_actor,r.id,m.id from public.fmg_chat_rooms r join public.fmg_chat_messages m on m.room_id=r.id
    where r.id=p_read_room and m.id=p_read_id and (r.kind='board' or p_actor=any(r.members))
    on conflict(person,room_id) do update set last_read=greatest(excluded.last_read,public.fmg_chat_reads.last_read);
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
      'revision',r.revision,'last',last_msg.id,'unread',u.total,'mentions',u.mentions
    ) order by coalesce(last_msg.created_at,r.created_at) desc,r.id)
    from public.fmg_chat_rooms r
    left join public.fmg_chat_reads seen on seen.room_id=r.id and seen.person=p_actor
    left join lateral (select m.id,m.created_at from public.fmg_chat_messages m
      where m.room_id=r.id order by m.id desc limit 1) last_msg on true
    cross join lateral (select count(*) total, count(*) filter(where p_actor=any(m.mentions)) mentions from public.fmg_chat_messages m
      where m.room_id=r.id and m.id>coalesce(seen.last_read,0) and (m.author<>p_actor or m.sage)) u
    where r.kind='board' or p_actor=any(r.members)), '[]'::jsonb)) into result;
  return result;
end;
$$;
revoke execute on function public.fmg_chat_inbox(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.fmg_chat_inbox(uuid,uuid,bigint) to service_role;


-- Search the authorized source rows, never a copied transcript. Closed
-- support tickets disappear automatically. Customer storage paths stay private.
create function public.fmg_chat_find(p_actor uuid,p_support boolean,p_view text,p_query text,
 p_scope uuid,p_author uuid,p_before timestamptz,p_key text)
returns jsonb language sql stable security invoker set search_path='' as $$
with staff as (
 select id,trim(first_name) as name from public.profiles
 where access in ('owner','admin','marketing','operations','user','sales') and nullif(trim(first_name),'') is not null
), available as (
 select m.id::text as key,m.room_id as room,null::uuid as ticket,m.author as actor,
   case when m.sage then 'Sage' else coalesce(p.name,'Former teammate') end as author,
   m.body,m.created_at,m.files,m.mentions,
   exists(select 1 from public.fmg_chat_messages child where child.room_id=m.room_id and child.reply_to=m.id)
     and m.reply_to is null as thread, r.title as location
 from public.fmg_chat_messages m join public.fmg_chat_rooms r on r.id=m.room_id left join staff p on p.id=m.author
 where (r.kind='board' or p_actor=any(r.members)) and (p_scope is null or p_scope=m.room_id)
 union all
 select m.id::text,null::uuid,m.conversation_id,m.author_id,
   coalesce(m.author_name,case when m.role='user' then coalesce(s.name,'Customer') else 'Support' end),
   coalesce(m.content,''),m.created_at,
   case when m.role='note' then coalesce(m.team_files,'[]'::jsonb)
     else coalesce((select jsonb_agg(jsonb_build_object('name',coalesce(att->>'name','Customer photo'),'customer',true))
       from jsonb_array_elements(case when jsonb_typeof(m.attachments)='array' then m.attachments else '[]'::jsonb end) att),'[]'::jsonb) end,
   case when m.role='note' then m.team_mentions else '{}'::uuid[] end,false,
   concat_ws(' ',s.subject,s.name)
 from public.support_messages m join public.support_conversations s on s.id=m.conversation_id
 where p_support and s.status in ('bot','needs_human','human') and (p_scope is null or p_scope=m.conversation_id)
), hits as (
 select a.*, flags.saved, flags.pinned from available a
 cross join lateral (
   select coalesce(bool_or(k.kind='save' and k.actor=p_actor),false) as saved,
          coalesce(bool_or(k.kind='pin'),false) as pinned
   from public.fmg_chat_marks k where (k.kind='pin' or k.actor=p_actor)
   and coalesce(k.message::text,k.support_message::text)=a.key
 ) flags
 where exists(select 1 from staff where id=p_actor)
 and (p_author is null or a.actor=p_author)
 and (p_before is null or (a.created_at,a.key)<(p_before,p_key))
 and case p_view when 'mentions' then p_actor=any(a.mentions)
   when 'files' then jsonb_array_length(a.files)>0
   when 'saved' then flags.saved when 'pins' then flags.pinned
   when 'threads' then a.thread when 'search' then true else false end
 and (p_query='' or strpos(lower(concat_ws(' ',a.body,a.author,a.location,
    (select string_agg(f->>'name',' ') from jsonb_array_elements(a.files) f))),lower(p_query))>0
    or (p_query ~ '^[0-9]{5,15}$' and strpos(replace(a.body,'-',''),p_query)>0))
 order by a.created_at desc,a.key desc limit 41
)
select coalesce(jsonb_agg(to_jsonb(h)-'mentions'-'location' order by h.created_at desc,h.key desc),'[]'::jsonb) from hits h;
$$;
revoke execute on function public.fmg_chat_find(uuid,boolean,text,text,uuid,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.fmg_chat_find(uuid,boolean,text,text,uuid,uuid,timestamptz,text) to service_role;

notify pgrst, 'reload schema';
