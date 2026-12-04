-- Activity log: what each person changed in FMG, for 30 days.
--
-- One trigger on every table (bar the ones listed below) writes a row here
-- whenever a signed-in team member or rep adds, edits or deletes a record:
-- who, when, which record, and the before/after of only the fields that moved.
--
-- WHO is recorded two ways:
--   * a save made straight from the browser carries the person's own sign-in,
--     so the database knows them (auth.uid());
--   * a save made by one of our server routes runs as the service role, so the
--     route passes the signed-in person along in an "x-fmg-actor" header
--     (lib/actorContext.ts). The header is believed ONLY from the service role,
--     so nobody can sign a change with someone else's name from a browser.
--
-- Changes with no person behind them (syncs, scheduled jobs, the SQL editor,
-- shoppers on the stores) are NOT recorded: this is a log of what users did.
--
-- The recorder can never stop a save: any error inside it is swallowed.
-- Read by /api/activity (owners and admins); nothing else can read the table.

create table if not exists public.activity_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    uuid not null,
  actor_name  text,
  /** 'browser' = saved straight from the page; 'server' = through an FMG route. */
  via         text not null,
  table_name  text not null,
  record_id   text,
  /** The record's name at the time (product name, order number, email…). */
  label       text,
  action      text not null check (action in ('insert', 'update', 'delete')),
  /** update: the changed fields' old values. delete: the whole row. */
  before      jsonb,
  /** update: the changed fields' new values. insert: the whole row. */
  after       jsonb
);

create index if not exists activity_log_at_idx on public.activity_log (at desc, id desc);
create index if not exists activity_log_actor_idx on public.activity_log (actor_id, at desc);
create index if not exists activity_log_record_idx on public.activity_log (table_name, record_id, at desc);

alter table public.activity_log enable row level security;
revoke all on public.activity_log from anon, authenticated;

create or replace function public.record_activity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_sub    text;
  v_role   text;
  v_header text;
  v_via    text := 'browser';
  v_actor  uuid;
  v_name   text;
  v_old    jsonb;
  v_new    jsonb;
  v_row    jsonb;
  v_before jsonb;
  v_after  jsonb;
  v_id     text;
  i        int;
begin
  -- No request behind this change (a scheduled job, the SQL editor): leave quietly.
  if v_claims is null then
    return null;
  end if;

  begin
    v_sub := nullif(v_claims::jsonb ->> 'sub', '');
    v_role := v_claims::jsonb ->> 'role';
    -- Signed in as nobody (the public key, or a sync running as the service role with no person passed along).
    if v_sub is null and v_role is distinct from 'service_role' then
      return null;
    end if;
    if v_sub is null then
      v_header := nullif(current_setting('request.headers', true), '')::jsonb ->> 'x-fmg-actor';
      if v_header is null or v_header = '' then
        return null;
      end if;
      v_sub := v_header;
      v_via := 'server';
    end if;
    v_actor := v_sub::uuid;

    -- Team members (a role and a name) and reps only. Shoppers share the sign-in system.
    -- Read through to_jsonb so a name column that isn't there (profiles has no last_name today) is just empty.
    select nullif(trim(coalesce(p.first_name, '') || ' ' || coalesce(to_jsonb(p) ->> 'last_name', '')), '')
      into v_name
      from public.profiles p
     where p.id = v_actor
       and (p.access = 'rep'
            or (p.access in ('owner', 'admin', 'user', 'sales', 'marketing', 'investor', 'operations')
                and nullif(trim(coalesce(p.first_name, '')), '') is not null));
    if not found then
      return null;
    end if;

    if tg_op <> 'INSERT' then v_old := to_jsonb(old); end if;
    if tg_op <> 'DELETE' then v_new := to_jsonb(new); end if;
    v_row := coalesce(v_new, v_old);

    if tg_op = 'UPDATE' then
      -- Only what moved, and never the housekeeping stamps on their own.
      select jsonb_object_agg(n.key, case when n.key ~* '(token|secret|password|api_key)' then '"[hidden]"'::jsonb else o.value end),
             jsonb_object_agg(n.key, case when n.key ~* '(token|secret|password|api_key)' then '"[hidden]"'::jsonb else n.value end)
        into v_before, v_after
        from jsonb_each(v_new) n
        join jsonb_each(v_old) o on o.key = n.key
       where n.value is distinct from o.value
         and n.key not in ('updated_at', 'modified_at', 'last_modified', 'updated_by', 'search_vector');
      if v_after is null then
        return null;
      end if;
    else
      select jsonb_object_agg(r.key, case when r.key ~* '(token|secret|password|api_key)' then '"[hidden]"'::jsonb else r.value end)
        into v_row
        from jsonb_each(v_row) r;
      if tg_op = 'INSERT' then v_after := v_row; else v_before := v_row; end if;
    end if;

    -- The record's key: its primary-key columns, handed over when the trigger was attached.
    v_row := coalesce(v_new, v_old);
    if tg_nargs > 0 then
      for i in 0 .. tg_nargs - 1 loop
        v_id := concat_ws(',', v_id, coalesce(v_row ->> tg_argv[i], ''));
      end loop;
    else
      v_id := v_row ->> 'id';
    end if;

    insert into public.activity_log (actor_id, actor_name, via, table_name, record_id, label, action, before, after)
    values (
      v_actor, v_name, v_via, tg_table_name, v_id,
      left(coalesce(
        nullif(v_row ->> 'display_name', ''), nullif(v_row ->> 'name', ''), nullif(v_row ->> 'title', ''),
        nullif(v_row ->> 'part', ''), nullif(v_row ->> 'order_number', ''), nullif(v_row ->> 'subject', ''),
        nullif(v_row ->> 'code', ''), nullif(v_row ->> 'slug', ''), nullif(v_row ->> 'email', ''),
        nullif(v_row ->> 'label', ''), nullif(v_row ->> 'key', '')), 200),
      lower(tg_op), v_before, v_after);
  exception when others then
    -- Logging must never stop the save it is describing.
    null;
  end;
  return null;
end;
$$;

revoke all on function public.record_activity() from public, anon, authenticated;

-- Puts the recorder on every table that should have it. Safe to run again:
-- run `select public.activity_log_attach();` after adding a new table.
create or replace function public.activity_log_attach()
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  t    record;
  args text;
begin
  for t in
    select c.oid, c.relname
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
       and c.relkind = 'r'
       and c.relname <> all (array[
         -- the logs themselves
         'activity_log', 'marketplace_push_log',
         -- sign-in secrets and private conversations
         'canva_tokens', 'user_email_accounts', 'sage_conversations', 'sage_usage_events',
         'support_messages', 'email_messages', 'email_threads',
         -- counters, tracking and queues nobody edits by hand
         'analytics_events', 'rate_limits', 'slack_events', 'user_notification_state',
         'email_message_opens', 'email_message_links', 'email_message_link_clicks',
         'email_send_job_recipients', 'image_delete_queue', 'storefront_carts',
         -- bulk copies of other systems, replaced wholesale by uploads and syncs
         'sales_orders_raw', 'sales_orders_current', 'so_items_raw', 'so_items_current',
         'so_shipments_raw', 'inventory_snapshot_items', 'pointb_inventory', 'competitor_stores',
         'sales_by_product_day_mat', 'sales_by_product_month_mat', 'commission_ar_status',
         'withheld_commissions', 'shopify_daily_metrics', 'faire_payout_orders'
       ])
  loop
    select string_agg(quote_literal(a.attname), ', ' order by k.ord)
      into args
      from pg_index ix
      cross join lateral unnest(ix.indkey) with ordinality as k(attnum, ord)
      join pg_attribute a on a.attrelid = ix.indrelid and a.attnum = k.attnum
     where ix.indrelid = t.oid and ix.indisprimary;

    execute format('drop trigger if exists activity_log_row on public.%I', t.relname);
    execute format(
      'create trigger activity_log_row after insert or update or delete on public.%I for each row execute function public.record_activity(%s)',
      t.relname, coalesce(args, ''));
  end loop;
end;
$$;

revoke all on function public.activity_log_attach() from public, anon, authenticated;

select public.activity_log_attach();

-- Keep 30 days. pg_cron is already on for the blog auto-publish.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if not exists (select 1 from cron.job where jobname = 'activity-log-30-days') then
      perform cron.schedule(
        'activity-log-30-days',
        '17 9 * * *',
        $job$delete from public.activity_log where at < now() - interval '30 days'$job$
      );
    end if;
  end if;
end;
$$;
