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
  select 'blocking', 'exactly 105 migrations applied before #39',
    case when (select count(*) from supabase_migrations.schema_migrations) = 105 then 0 else 1 end::bigint
  union all
  select 'blocking', 'new review, reservation and resolution columns do not exist yet', count(*)
  from pg_attribute
  where attrelid = 'public.payment_attempts'::regclass and attnum > 0 and not attisdropped
    and attname in ('checkout_idempotency_key', 'checkout_request_params', 'review_required_at', 'review_reason_code',
      'received_amount', 'received_subtotal', 'received_tax', 'received_currency', 'received_at',
      'received_stripe_customer_id', 'review_resolved_at')
  union all
  select 'blocking', 'ledger table and new indexes do not exist yet', count(*)
  from pg_class
  where relnamespace = 'public'::regnamespace
    and (relname like 'payment\_attempt\_review\_resolutions%'
      or relname in ('payment_attempts_checkout_idempotency_key_key', 'payment_attempts_one_live_per_booking_idx',
        'payment_attempts_review_required_idx'))
  union all
  select 'blocking', 'new constraints do not exist yet', count(*)
  from pg_constraint
  where conrelid = 'public.payment_attempts'::regclass
    and conname in ('payment_attempts_reservation_check', 'payment_attempts_review_reason_check', 'payment_attempts_review_state_check')
  union all
  select 'blocking', 'guard, evidence and resolution functions do not exist yet (any signature)', count(*)
  from pg_proc
  where pronamespace = 'public'::regnamespace
    and proname in ('guard_payment_attempt', 'forbid_payment_review_evidence_change', 'resolve_payment_attempt_review')
  union all
  select 'blocking', 'columns used by the guard and resolver exist', count(*)
  from (values
    ('payment_attempts', array['id','booking_order_id','mode','stripe_checkout_session_id','stripe_customer_id','stripe_setup_intent_id',
      'stripe_payment_intent_id','amount','currency','status','created_at','payment_method_type','package_subtotal_before_ach_incentive','ach_savings_amount']),
    ('booking_orders', array['id','quote_request_id','customer_id','booking_type','status','frequency','prepaid_package_total','effective_price_per_visit']),
    ('customers', array['id','stripe_customer_id']),
    ('prepaid_packages', array['booking_order_id']),
    ('admin_users', array['id','role','active']),
    ('stripe_webhook_events', array['stripe_event_id','event_type','processing_status','failure_reason','payload'])
  ) need(tbl, cols), unnest(need.cols) col
  where not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.' || need.tbl)
    and a.attname = col and a.attnum > 0 and not a.attisdropped)
  union all
  select 'blocking', 'stripe_webhook_events accepts the queued fulfillment job', count(*)
  from pg_constraint
  where conrelid = to_regclass('public.stripe_webhook_events') and contype = 'c'
    and (pg_get_constraintdef(oid) ~ '(event_type|stripe_event_id)'
      or (pg_get_constraintdef(oid) ~ 'processing_status' and pg_get_constraintdef(oid) !~ '''failed'''))
  union all
  select 'blocking', 'webhook claim function exists',
    (not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and proname = 'claim_stripe_webhook_event'))::int::bigint
  union all
  select 'blocking', 'at least one active owner can resolve reviews',
    (not exists (select 1 from public.admin_users where active and role in ('owner_admin', 'admin')))::int::bigint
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
  select 'advisory', 'created attempts older than 24 hours (left untouched; Stripe is checked on retry)', count(*)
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
