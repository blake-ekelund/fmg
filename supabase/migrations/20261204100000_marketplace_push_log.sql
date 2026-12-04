-- Every push from FMG to a MarketTime or Faire listing (lib/marketplacePush.ts):
-- who, which listing, and each field's value before and after, so a push can be
-- undone. Written by the server with the service role only. A push is refused
-- until this table exists: no log, no undo, no push.
create table if not exists public.marketplace_push_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid,
  user_name text,
  site text not null check (site in ('markettime', 'faire')),
  sku text not null,
  product text,
  -- MarketTime: {"recordID": 123}. Faire: {"productId": "p_…", "variantId": "po_…"}.
  listing_ref jsonb not null,
  listing_title text,
  -- [{"field": "description", "label": "Description", "kind": "text", "from": …, "to": …}]
  changes jsonb not null,
  -- started: logged, write not finished. ok: written and read back.
  -- check: written, but the read-back wasn't what we expected (see detail).
  -- failed: the site refused it; nothing changed.
  status text not null default 'started' check (status in ('started', 'ok', 'check', 'failed')),
  detail text,
  -- Set on the row that undoes another.
  undo_of uuid references public.marketplace_push_log (id),
  -- Set on the row that was undone.
  undone_at timestamptz,
  undone_by text
);

create index if not exists marketplace_push_log_sku_idx on public.marketplace_push_log (sku, created_at desc);
create index if not exists marketplace_push_log_created_idx on public.marketplace_push_log (created_at desc);

alter table public.marketplace_push_log enable row level security;
