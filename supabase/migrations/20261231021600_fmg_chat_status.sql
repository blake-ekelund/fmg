alter table public.fmg_chat_presence
 add column availability text not null default 'online' check(availability in ('online','away','busy','pto')),
 add column status_note text not null default '' check(length(status_note)<=80),
 add column return_on date;
-- Returning on a given date restores automatic presence at midnight Central.
-- A manual status never makes a disconnected person appear online.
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
      'id',p.id,'name',trim(p.first_name),'online',coalesce(h.seen_at>now()-interval '85 seconds',false),
      'availability',case when expired then 'online' else coalesce(h.availability,'online') end,
      'note',case when expired then '' else coalesce(h.status_note,'') end,
      'returnOn',case when expired then null else h.return_on end
    ) order by lower(p.first_name),p.id)
    from public.profiles p left join public.fmg_chat_presence h on h.person=p.id
    cross join lateral (select h.return_on <= (now() at time zone 'America/Chicago')::date as expired) expiry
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
