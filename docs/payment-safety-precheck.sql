-- READ-ONLY precheck for 20261230000000_add_payment_attempt_review_and_checkout_guard.sql.
-- Changes nothing. Run against the target database (Preview first).
-- Any 'blocking' row with ok = false means stop and review.
-- 'advisory' rows describe legacy attempts the new code will inspect or hold.

with live as (
  select p.*, b.quote_request_id, b.status as booking_status, b.prepaid_package_total
  from public.payment_attempts p
  join public.booking_orders b on b.id = p.booking_order_id
  where p.status in ('created', 'processing', 'completed')
),
open_attempts as (
  select * from live where status in ('created', 'processing')
),
checks(severity, check_name, conflicts) as (
  select 'blocking', 'PR #40 migration 20261229230000 is the latest applied',
    case when (select max(version) from supabase_migrations.schema_migrations) = '20261229230000' then 0 else 1 end::bigint
  union all
  select 'advisory', 'Preview migration count is 105 before applying #39',
    case when (select count(*) from supabase_migrations.schema_migrations) = 105 then 0 else 1 end::bigint
  union all
  select 'blocking', 'new review/reservation columns do not exist yet', count(*)
  from information_schema.columns
  where table_schema = 'public' and table_name = 'payment_attempts'
    and column_name in ('checkout_idempotency_key', 'checkout_request_params', 'review_required_at', 'review_reason_code')
  union all
  select 'blocking', 'resolution ledger does not exist yet',
    (to_regclass('public.payment_attempt_review_resolutions') is not null)::int::bigint
  union all
  select 'blocking', 'guard/resolve functions and indexes do not exist yet',
    (to_regprocedure('public.guard_payment_attempt()') is not null
      or to_regprocedure('public.resolve_payment_attempt_review(uuid,text,text,uuid,text,text,text,numeric,text)') is not null
      or to_regclass('public.payment_attempts_one_live_per_booking_idx') is not null
      or to_regclass('public.payment_attempts_review_required_idx') is not null)::int::bigint
  union all
  select 'blocking', 'no booking has more than one live or completed attempt', count(*)
  from (select booking_order_id from live group by 1 having count(*) > 1) d
  union all
  select 'blocking', 'no unexpected triggers on payment_attempts', count(*)
  from pg_trigger
  where tgrelid = 'public.payment_attempts'::regclass and not tgisinternal
    and tgname <> 'payment_attempts_set_updated_at'
  union all
  select 'advisory', 'open attempts without a Stripe customer', count(*)
  from open_attempts where stripe_customer_id is null
  union all
  select 'advisory', 'open attempts whose Stripe customer differs from the customer record', count(*)
  from open_attempts o
  join public.booking_orders b on b.id = o.booking_order_id
  join public.customers c on c.id = b.customer_id
  where c.stripe_customer_id is distinct from o.stripe_customer_id
  union all
  select 'advisory', 'open attempts in a currency other than usd', count(*)
  from open_attempts where lower(currency) <> 'usd'
  union all
  select 'advisory', 'open payment attempts inconsistent with the frozen package total', count(*)
  from open_attempts
  where mode = 'payment' and (
    amount is null or prepaid_package_total is null
    or case when payment_method_type = 'us_bank_account'
      then package_subtotal_before_ach_incentive is distinct from prepaid_package_total
        or ach_savings_amount is distinct from prepaid_package_total - amount
        or amount <> round(prepaid_package_total * 0.99, 2)
      else amount <> prepaid_package_total end
  )
  union all
  select 'advisory', 'created attempts older than 24 hours (likely missed expiry webhook)', count(*)
  from open_attempts where status = 'created' and created_at < now() - interval '24 hours'
  union all
  select 'advisory', 'payments currently processing', count(*)
  from open_attempts where status = 'processing'
  union all
  select 'advisory', 'quotes with live attempts on more than one booking', count(*)
  from (select quote_request_id from live group by 1 having count(distinct booking_order_id) > 1) d
)
select severity, check_name, conflicts, conflicts = 0 as ok from checks
order by severity, check_name;
