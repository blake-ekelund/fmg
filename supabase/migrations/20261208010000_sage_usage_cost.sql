-- Sage Usage: what each question cost.
--
-- Every reply from the AI provider says how many tokens it used. From here on
-- each row keeps those counts (added up over every round of the answer), the
-- model that answered, and the cost in dollars at the price on that day
-- (lib/assistant/sageUsage.ts PRICES). A chat's cost is the sum of its rows
-- (chat_id). Rows from before this have none (cost_usd is null).
alter table public.sage_usage_events add column if not exists model text;
alter table public.sage_usage_events add column if not exists input_tokens integer;
alter table public.sage_usage_events add column if not exists output_tokens integer;
alter table public.sage_usage_events add column if not exists cache_write_tokens integer;
alter table public.sage_usage_events add column if not exists cache_read_tokens integer;
alter table public.sage_usage_events add column if not exists cost_usd numeric(12, 6);
