-- Keep the source observed by the sender separate from historical inferences.
alter table public.email_send_job_recipients
  add column if not exists suppression_source text,
  add column if not exists suppression_match text;

-- Older senders wrote "Unsubscribed" for every kind of suppression. Preserve
-- that original fact. Freeze a hint only when the list entry predated the job.
-- Never consult a customer's current address or change any delivery status.
update public.email_send_job_recipients r
set suppression_match = u.source
from public.email_send_jobs j, public.email_unsubscribes u
where r.job_id = j.id and r.status = 'skipped'
  and r.error_text in ('Unsubscribed','Test address is unsubscribed')
  and r.suppression_source is null and r.suppression_match is null
  and u.created_at <= j.created_at
  and u.email = lower(btrim(case when r.error_text = 'Test address is unsubscribed'
                               then j.test_email else r.customer_email end));

create index if not exists email_sent_inbox_per_job
  on public.email_send_job_recipients(job_id, lower(btrim(customer_email))) where status = 'sent';

-- Expose the test flag without giving the query catalog the tester's address.
create or replace view public.email_campaign_sends with (security_invoker = true) as
select j.id, j.subject_template, j.brand, j.transport, j.status, j.target_count, j.sent_count,
       j.failed_count, j.started_at, j.completed_at, j.created_at, j.error_summary,
       (j.created_at at time zone 'America/Chicago')::date as campaign_date,
       nullif(btrim(j.test_email),'') is not null as is_test
from public.email_send_jobs j;

create or replace view public.email_campaign_exceptions with (security_invoker = true) as
with outcomes as (
  select j.id as campaign_id, j.subject_template as subject, j.brand,
         (j.created_at at time zone 'America/Chicago')::date as campaign_date,
         nullif(btrim(j.test_email),'') is not null as is_test,
         r.id as recipient_id, r.customer_name, r.customer_type, r.customer_ref,
         nullif(btrim(case when r.status = 'failed' or r.error_text in ('Test address is unsubscribed','Test address suppressed')
                          then coalesce(nullif(btrim(j.test_email),''), r.customer_email)
                          else r.customer_email end),'') as email,
         r.status, r.error_text, r.suppression_source, r.suppression_match
  from public.email_send_job_recipients r join public.email_send_jobs j on j.id = r.job_id
  where r.status in ('failed','skipped')
)
select campaign_id, subject, brand, campaign_date, is_test, recipient_id,
       customer_name, customer_type, customer_ref, email, status,
       case
         when status = 'failed' and error_text ilike '%422%' and error_text ilike '%invalid%to%field%' then 'Invalid recipient'
         when status = 'failed' then 'Send failed'
         when error_text like 'Duplicate address%' then 'Duplicate address'
         when error_text like 'Cancelled%' then 'Cancelled'
         when error_text = 'No email address on file' then 'No email on file'
         when coalesce(suppression_source, suppression_match) = 'bounce' then 'Prior bounce'
         when coalesce(suppression_source, suppression_match) = 'complaint' then 'Spam complaint'
         when coalesce(suppression_source, suppression_match) = 'manual' then 'Manual suppression'
         when coalesce(suppression_source, suppression_match) = 'link' then 'Unsubscribed'
         when suppression_source is not null or error_text in ('Unsubscribed','Test address is unsubscribed') then 'Suppressed'
         when nullif(error_text,'') is null then 'Reason unavailable' else 'Other skip'
       end as reason,
       case when suppression_source is null and suppression_match is not null then 'Inferred from suppression list'
            when nullif(error_text,'') is null then 'Unavailable' else 'Send log' end as reason_source,
       case when error_text ~* '(authorization:|bearer[[:space:]]|api[_-]?key[=:]|access_token=|re_[a-z0-9_]{16,})'
            then 'Sensitive error details withheld'
            else nullif(error_text,'') end as detail,
       case when email is not null and not is_test then exists (
         select 1 from public.email_send_job_recipients s where s.job_id = campaign_id
           and s.status = 'sent' and lower(btrim(s.customer_email)) = lower(outcomes.email)
       ) end as also_sent
from outcomes;

revoke all on public.email_campaign_sends, public.email_campaign_exceptions from public, anon, authenticated;
grant select on public.email_campaign_sends, public.email_campaign_exceptions to service_role;
