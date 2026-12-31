-- Service-only capabilities. Storage access is via short-lived, path-specific
-- signatures issued after the same room membership check as reading a message.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('fmg-chat-files','fmg-chat-files',false,52428800,array[
 'image/jpeg','image/png','image/webp','image/gif','image/avif','image/heic','image/heif','image/tiff',
 'video/mp4','video/quicktime','video/webm','audio/mpeg','audio/mp4','audio/wav','audio/ogg',
 'application/pdf','text/plain','text/csv','application/zip','application/msword',
 'application/vnd.ms-excel','application/vnd.ms-powerpoint',
 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]);
alter table public.fmg_chat_rooms add column revision bigint not null default 0;
alter table public.fmg_chat_messages add column files jsonb not null default '[]'::jsonb
  check (jsonb_typeof(files)='array' and jsonb_array_length(files)<=5), add column edited_at timestamptz;
alter table public.support_messages add column team_files jsonb
  check(team_files is null or (role='note' and jsonb_typeof(team_files)='array' and jsonb_array_length(team_files)<=5)),
  add column team_edited_at timestamptz;
grant update(revision) on public.fmg_chat_rooms to service_role;
grant update(body,edited_at,reply_to), delete on public.fmg_chat_messages to service_role;
grant delete on public.fmg_chat_reads to service_role;

-- Kept separate from customer transcripts. One reaction per emoji per person.
create table public.fmg_chat_reactions (
  id uuid primary key default gen_random_uuid(),
  message bigint references public.fmg_chat_messages(id) on delete cascade,
  support_message uuid references public.support_messages(id) on delete cascade,
  actor uuid not null, emoji text not null check(length(emoji) between 1 and 16),
  check(num_nonnulls(message,support_message)=1),
  unique(message,actor,emoji), unique(support_message,actor,emoji)
);
alter table public.fmg_chat_reactions enable row level security;
revoke all on public.fmg_chat_reactions from public,anon,authenticated,service_role;
grant select,insert,delete on public.fmg_chat_reactions to service_role;

-- Reactions and edits invalidate the whole loaded range, including older
-- pages, without manufacturing unread messages or exposing a message payload.
create function public.fmg_chat_changed() returns trigger
language plpgsql security invoker set search_path='' as $$
declare target uuid; mid bigint;
begin
  if tg_table_name='fmg_chat_reactions' then
    mid := case when tg_op='DELETE' then old.message else new.message end;
    if mid is null then return null; end if;
    select room_id into target from public.fmg_chat_messages where id=mid;
  else
    target := old.room_id;
  end if;
  update public.fmg_chat_rooms set revision=revision+1 where id=target;
  return null;
end;
$$;
revoke execute on function public.fmg_chat_changed() from public,anon,authenticated;
grant execute on function public.fmg_chat_changed() to service_role;
create trigger fmg_chat_revision_notify after update of revision on public.fmg_chat_rooms
  for each row execute function public.fmg_chat_wake();
create trigger fmg_chat_changed_message after update of body or delete on public.fmg_chat_messages
  for each row execute function public.fmg_chat_changed();
create trigger fmg_chat_changed_reaction after insert or delete on public.fmg_chat_reactions
  for each row execute function public.fmg_chat_changed();

-- Preserve independent replies and read cursors while actually removing the
-- selected message, dependent reactions and any matching saved Sage draft.
create function public.fmg_chat_delete(p_actor uuid,p_room uuid,p_id bigint) returns boolean
language plpgsql security invoker set search_path='' as $$
declare prev bigint; request uuid;
begin
  if not exists(select 1 from public.fmg_chat_rooms where id=p_room
    and (kind='board' or p_actor=any(members))) then return false; end if;
  select request_id into request from public.fmg_chat_messages
    where id=p_id and author=p_actor and room_id=p_room for update;
  if not found then return false; end if;
  select max(id) into prev from public.fmg_chat_messages where room_id=p_room and id<p_id;
  if prev is null then
    delete from public.fmg_chat_reads where room_id=p_room and last_read=p_id;
  else
    update public.fmg_chat_reads set last_read=prev where room_id=p_room and last_read=p_id;
  end if;
  update public.fmg_chat_messages set reply_to=null where room_id=p_room and reply_to=p_id;
  delete from public.fmg_chat_previews where room_id=p_room and (reply_to=p_id or (person=p_actor and id=request));
  delete from public.fmg_chat_messages where room_id=p_room and id=p_id and author=p_actor;
  return found;
end;
$$;
revoke execute on function public.fmg_chat_delete(uuid,uuid,bigint) from public,anon,authenticated;
grant execute on function public.fmg_chat_delete(uuid,uuid,bigint) to service_role;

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
      'id',p.id,'name',trim(p.first_name),'online',coalesce(h.seen_at>now()-interval '85 seconds',false)
    ) order by lower(p.first_name),p.id)
    from public.profiles p left join public.fmg_chat_presence h on h.person=p.id
    where nullif(trim(p.first_name),'') is not null and p.access in ('owner','admin','marketing','operations','user','sales')), '[]'::jsonb),
    'rooms',coalesce((select jsonb_agg(jsonb_build_object(
      'id',r.id,'kind',r.kind,'title',r.title,'description',r.description,'members',r.members,
      'revision',r.revision,'last',last_msg.id,'unread',u.total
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

notify pgrst, 'reload schema';
