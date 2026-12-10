-- A/R aging: what each customer owes, by age, from QuickBooks' "A/R Aging
-- Summary" report. Accounting uploads the report on /accounting/ar; each upload
-- is kept (one header row + one row per customer) and the newest is what the
-- page and the rep portal show. Staff read/write directly; reps only ever see
-- their own customers through /api/portal/ar (service role, agency-scoped).

create table if not exists public.ar_aging_uploads (
  id uuid primary key default gen_random_uuid(),
  as_of date not null,
  file_name text,
  customer_count integer not null default 0,
  total numeric(14,2) not null default 0,
  uploaded_by uuid references auth.users(id) on delete set null,
  uploaded_by_name text,
  uploaded_at timestamptz not null default now()
);

create table if not exists public.ar_aging_rows (
  id bigint generated always as identity primary key,
  upload_id uuid not null references public.ar_aging_uploads(id) on delete cascade,
  customer_name text not null,
  current_amt numeric(14,2) not null default 0,
  d1_30 numeric(14,2) not null default 0,
  d31_60 numeric(14,2) not null default 0,
  d61_90 numeric(14,2) not null default 0,
  d90_plus numeric(14,2) not null default 0,
  total numeric(14,2) not null default 0
);

create index if not exists ar_aging_rows_upload_idx on public.ar_aging_rows (upload_id);
create index if not exists ar_aging_uploads_latest_idx on public.ar_aging_uploads (as_of desc, uploaded_at desc);

alter table public.ar_aging_uploads enable row level security;
alter table public.ar_aging_rows enable row level security;

drop policy if exists ar_aging_uploads_staff on public.ar_aging_uploads;
create policy ar_aging_uploads_staff on public.ar_aging_uploads
  for all to authenticated using (auth_is_internal()) with check (auth_is_internal());

drop policy if exists ar_aging_rows_staff on public.ar_aging_rows;
create policy ar_aging_rows_staff on public.ar_aging_rows
  for all to authenticated using (auth_is_internal()) with check (auth_is_internal());
