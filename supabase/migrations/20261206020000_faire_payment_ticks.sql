-- Accounting → Faire Payouts: one row per customer payment, not per payout day.
--
-- Faire pays each order on its own, so the page now lists every paid order as
-- its own customer payment. The "Entered in QBO" tick and the journal-entry
-- link therefore move from the day (faire_payouts) to the order
-- (faire_payout_orders). The hourly sync only writes the Faire columns, so
-- these three are never overwritten by it.
--
-- faire_payouts is left in place (nothing reads it any more except the
-- dashboard's fallback until this migration is applied).

alter table faire_payout_orders
  add column if not exists qbo_entered_at   timestamptz,
  add column if not exists qbo_entered_by   uuid references auth.users (id) on delete set null,
  add column if not exists journal_entry_id uuid references faire_journal_entries (id) on delete set null;

create index if not exists faire_payout_orders_journal_idx
  on faire_payout_orders (journal_entry_id)
  where journal_entry_id is not null;

-- Carry the day-level ticks and entry links down to that day's orders.
update faire_payout_orders o
   set qbo_entered_at   = p.qbo_entered_at,
       qbo_entered_by   = p.qbo_entered_by,
       journal_entry_id = p.journal_entry_id
  from faire_payouts p
 where p.payout_date = o.payout_date
   and o.qbo_entered_at is null
   and o.journal_entry_id is null
   and (p.qbo_entered_at is not null or p.journal_entry_id is not null);

comment on table faire_payout_orders is
  'Paid Faire orders (one customer payment each) + their payout breakdown, synced hourly from the Faire API, with the Entered-in-QBO tick and journal-entry link. Service-role only.';
