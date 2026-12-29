-- Team analytics must not re-expose settlement answers or saved downloads.
-- Protect the whole thread, including follow-up turns with no tool calls.
-- Explicit tool markers cover new requests. The text checks cover older logs.
create view public.sage_usage_nonfinancial
with (security_invoker = true, security_barrier = true) as
with restricted as materialized (
  select id, user_id, chat_id
  from public.sage_usage_events
  where pathname like '%/amazon-payments%'
     or tools_used ilike '%amazon%'
     or files::text ilike '%amazon_settlements%'
     or concat_ws(' ', question, answer, page_title, files::text)
        ~* '(amazon.{0,80}(settlement|payment|deposit|payout|journal)|(settlement|payment|deposit|payout|journal).{0,80}amazon)'
)
select e.* from public.sage_usage_events e
where not exists (
  select 1 from restricted r
  where e.id = r.id or (e.chat_id = r.chat_id and e.user_id is not distinct from r.user_id)
);
revoke all on public.sage_usage_nonfinancial from public, anon, authenticated;
grant select on public.sage_usage_nonfinancial to service_role;
