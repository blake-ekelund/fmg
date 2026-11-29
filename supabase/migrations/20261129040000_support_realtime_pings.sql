-- Customer Service: instant alerts and messages.
--
-- Until now both sides found out about a chat by asking on a timer: the FMG
-- headphones every 30 seconds, the bell every 60, the inbox every 8, the
-- storefront widget every 4 (15 with the panel closed) — and browsers slow
-- those timers right down in a background tab. So a customer could wait most
-- of a minute before anyone was alerted.
--
-- These triggers send a Realtime broadcast the moment a chat row changes:
--
--   support:staff        every new message, new conversation, and change of
--                        status / owner — FMG's headphones, bell and inbox
--                        listen and refresh at once.
--   support:c:<conv id>  what the shopper's widget cares about on its own
--                        thread: a reply (not internal notes), a status change,
--                        the rep typing.
--
-- A broadcast is only a nudge to go and fetch: it carries ids, never message
-- text, names or emails, and both sides still read through their own
-- authenticated routes. The timers stay as a slower fallback, so if Realtime
-- is ever down nothing breaks — it just goes back to how it was.
--
-- Every send is wrapped so a Realtime problem can never fail the insert or
-- update that fired it.

create or replace function public.support_ping_message()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  begin
    perform realtime.send(
      jsonb_build_object('conversation_id', new.conversation_id, 'role', new.role),
      'message',
      'support:staff',
      false
    );
    -- Internal notes are the team's own; the shopper's widget isn't nudged for them.
    if new.role <> 'note' then
      perform realtime.send(
        jsonb_build_object('seq', new.seq),
        'message',
        'support:c:' || new.conversation_id::text,
        false
      );
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

create or replace function public.support_ping_conversation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  now_row jsonb := to_jsonb(new);
  old_row jsonb := case when tg_op = 'UPDATE' then to_jsonb(old) else '{}'::jsonb end;
  state_changed boolean;
  typing_changed boolean;
begin
  -- Read through jsonb so a column that isn't there yet (agent_typing_at,
  -- resolved_at) is simply null rather than an error.
  state_changed :=
    tg_op = 'INSERT'
    or now_row->>'status' is distinct from old_row->>'status'
    or now_row->>'assigned_to' is distinct from old_row->>'assigned_to'
    or now_row->>'resolved_at' is distinct from old_row->>'resolved_at';
  typing_changed := now_row->>'agent_typing_at' is distinct from old_row->>'agent_typing_at';

  begin
    if state_changed then
      perform realtime.send(
        jsonb_build_object('conversation_id', new.id, 'status', new.status),
        'conversation',
        'support:staff',
        false
      );
    end if;
    if state_changed or typing_changed then
      perform realtime.send(
        jsonb_build_object('status', new.status),
        case when state_changed then 'conversation' else 'typing' end,
        'support:c:' || new.id::text,
        false
      );
    end if;
  exception when others then
    null;
  end;
  return null;
end;
$$;

drop trigger if exists support_messages_ping on public.support_messages;
create trigger support_messages_ping
  after insert on public.support_messages
  for each row execute function public.support_ping_message();

drop trigger if exists support_conversations_ping on public.support_conversations;
create trigger support_conversations_ping
  after insert or update on public.support_conversations
  for each row execute function public.support_ping_conversation();
