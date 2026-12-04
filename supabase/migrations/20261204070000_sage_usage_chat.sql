-- Sage Usage: open the full chat behind a row.
--
-- Until now sage_usage_events kept the question but never the answer, so an
-- owner looking at "Couldn't help" had no way to see what Sage actually said.
-- From here on each row also keeps Sage's answer and a key shared by every
-- question in the same chat, so the Sage Usage page can show the whole
-- exchange in order. Rows from before this have neither (answer is null).
--
-- Same access as before: service-role only, RLS on with no policies. Owners
-- and admins read it through /api/help/usage; the Sage widget tells staff so.

alter table sage_usage_events add column if not exists chat_id text;
alter table sage_usage_events add column if not exists answer text;

create index if not exists sage_usage_events_chat_idx on sage_usage_events (chat_id, created_at);

comment on table sage_usage_events is
  'One row per question asked of Sage (question, answer, page, tools, outcome, rating); chat_id groups the questions of one chat. Service-role only; RLS on with no policies.';
