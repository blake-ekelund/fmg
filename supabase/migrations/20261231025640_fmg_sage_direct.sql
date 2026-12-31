-- Keep Sage DMs outside staff messages, history recall and usage transcripts.
create table public.fmg_sage_direct (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  messages jsonb not null check (jsonb_typeof(messages)='array'),
  updated_at timestamptz not null default now()
);
create index fmg_sage_direct_history on public.fmg_sage_direct(user_id,updated_at desc);

-- A review button consumes the server's exact proposal, once, for its author.
create table public.fmg_sage_actions (
  id uuid primary key default gen_random_uuid(),
  actor uuid not null references public.profiles(id) on delete cascade,
  tool text not null,
  payload jsonb not null,
  expires_at timestamptz not null default (now() + interval '20 minutes')
);
create index fmg_sage_action_expiry on public.fmg_sage_actions(expires_at);
create index fmg_sage_action_owner on public.fmg_sage_actions(actor);
alter table public.fmg_sage_direct enable row level security;
alter table public.fmg_sage_actions enable row level security;
revoke all on public.fmg_sage_direct, public.fmg_sage_actions from public,anon,authenticated,service_role;
grant select,insert,update,delete on public.fmg_sage_direct to service_role;
grant select,insert,delete on public.fmg_sage_actions to service_role;

-- A null room is reserved for a user's private product projects and draft quota.
-- No staff message, board membership or personal notebook is involved.
alter table public.fmg_chat_projects alter column room_id drop not null;
alter table public.fmg_chat_previews alter column room_id drop not null,
  add constraint fmg_sage_private_slot check(room_id is not null or (body is null and reply_to is null));
create function public.fmg_sage_reserve_draft(p_actor uuid) returns uuid
language plpgsql security invoker set search_path='' as $$
declare reserved uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text,17));
  delete from public.fmg_chat_previews where created_at < now()-interval '15 minutes';
  if (select count(*) from public.fmg_chat_previews where person=p_actor)>=12 then return null; end if;
  insert into public.fmg_chat_previews(person,room_id) values(p_actor,null) returning id into reserved;
  return reserved;
end;
$$;
revoke execute on function public.fmg_sage_reserve_draft(uuid) from public,anon,authenticated;
grant execute on function public.fmg_sage_reserve_draft(uuid) to service_role;
notify pgrst,'reload schema';
