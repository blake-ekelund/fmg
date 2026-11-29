-- Chat resolutions: what the storefront concierge files when a shopper has a
-- problem with a small order line and accepts one of three remedies, in the
-- order the chat offers them: store credit, a replacement, a refund.
--
-- Nothing here is carried out on its own. A row lands `pending`, an OWNER
-- approves or declines it in FMG (dashboard → Approvals), and only approval
-- issues the credit code, creates the $0 replacement order, or sends the
-- Stripe refund (lib/supportResolutions.ts). What was done is kept in
-- `outcome`; a failure while carrying it out is kept in `error` with the row
-- left `failed` so it can be retried.
--
-- The $50 ceiling is enforced three times on purpose: by the chat tool, by
-- this CHECK, and again when the approval is carried out.

create table if not exists public.support_resolutions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  store text not null check (store in ('sassy', 'ni')),
  conversation_id uuid references public.support_conversations (id) on delete set null,
  order_id uuid references public.orders (id) on delete set null,
  order_number bigint not null,
  email text not null,
  customer_name text,
  kind text not null check (kind in ('store_credit', 'replacement', 'refund')),
  -- Value of the affected lines after the order's own discount; excludes tax
  -- and shipping. For a replacement it is the value of what is re-sent.
  amount numeric(10, 2) not null check (amount > 0 and amount <= 50),
  -- [{ part, name, form, quantity, price }]
  items jsonb not null default '[]'::jsonb,
  reason text not null default '',
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'declined', 'failed')),
  decided_at timestamptz,
  decided_by uuid references public.profiles (id) on delete set null,
  decision_note text,
  -- { code } | { replacement_order_number } | { refund_id }
  outcome jsonb,
  error text
);

create index if not exists support_resolutions_status_idx
  on public.support_resolutions (status, created_at desc);
create index if not exists support_resolutions_conversation_idx
  on public.support_resolutions (conversation_id);

-- One live request per order: a second problem on the same order goes to a
-- person rather than stacking remedies. A declined request frees the order.
create unique index if not exists support_resolutions_one_open_per_order
  on public.support_resolutions (store, order_number)
  where status in ('pending', 'approved', 'failed');

-- Service role only, like the support tables it hangs off.
alter table public.support_resolutions enable row level security;

-- Retail orders now keep their Stripe PaymentIntent in the column wholesale
-- already uses (20260814000000), so a refund doesn't have to dig it out of
-- the order note. Older retail orders are still read from the note.
alter table public.orders add column if not exists payment_intent_id text;
