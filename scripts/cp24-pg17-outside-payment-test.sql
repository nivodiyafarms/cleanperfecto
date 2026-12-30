-- CP-24 local Postgres 17 harness for record_outside_visit_payment_with_audit.
-- Uses production-equivalent financial freeze triggers (NOT no-ops) and the
-- shared visit_payment_claim advisory lock via claim_visit_payment_attempt.
-- Concurrent races are driven by scripts/cp24-pg17-outside-payment-test.sh
-- with genuinely separate database connections. Never touches remote Supabase.

\set ON_ERROR_STOP on

drop schema if exists public cascade;
create schema public;
create extension if not exists pgcrypto;

create table public.admin_users (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('admin', 'owner_admin', 'operations')),
  active boolean not null default true
);

create table public.customers (
  id uuid primary key default gen_random_uuid()
);

create table public.booking_orders (
  id uuid primary key default gen_random_uuid(),
  calculated_total numeric(10,2) not null,
  booking_type text not null,
  frequency text not null,
  pricing_snapshot jsonb,
  status text not null default 'confirmed'
);

create table public.service_visits (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  booking_order_id uuid references public.booking_orders(id),
  prepaid_package_id uuid,
  recurring_schedule_id uuid,
  visit_number smallint,
  frequency text,
  status text not null check (status in ('requested','scheduled','work_finished','completed','cancelled')),
  work_finished_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  review_request_suppressed boolean not null default false
);

create table public.service_visit_pricing (
  id uuid primary key default gen_random_uuid(),
  service_visit_id uuid not null unique references public.service_visits(id),
  pricing_version text not null,
  pricing_snapshot jsonb not null default '{}',
  base_amount numeric(10,2) not null default 0,
  add_on_ids text[] not null default '{}',
  add_on_amount numeric(10,2) not null default 0,
  custom_charge_amount numeric(10,2) not null default 0,
  custom_discount_amount numeric(10,2) not null default 0,
  total_amount numeric(10,2) not null default 0,
  amount_due_from_customer numeric(10,2) not null default 0,
  price_status text not null,
  payment_status text not null default 'awaiting_payment',
  previously_approved_amount numeric(10,2),
  requires_customer_approval boolean not null default false,
  confirmed_at timestamptz,
  confirmed_by text,
  revision_number int not null default 0
);

create table public.service_visit_payments (
  id uuid primary key default gen_random_uuid(),
  service_visit_id uuid not null unique references public.service_visits(id),
  service_visit_pricing_id uuid references public.service_visit_pricing(id),
  approved_amount numeric(10,2) not null default 0,
  referral_credit_amount numeric(10,2) not null default 0,
  tip_basis_amount numeric(10,2),
  tip_selection_type text,
  tip_percentage numeric(10,2),
  tip_amount numeric(10,2),
  tax_amount numeric(10,2),
  total_amount numeric(10,2),
  tip_selected_at timestamptz,
  tip_confirmed_at timestamptz,
  payment_method_type text check (payment_method_type is null or payment_method_type in ('stripe_card','zelle','cash')),
  external_payment_reference text,
  stripe_payment_intent_id text,
  stripe_customer_id text,
  stripe_payment_method_id text,
  card_brand text,
  card_last4 text,
  stripe_tax_calculation_id text,
  stripe_tax_transaction_id text,
  tax_transaction_status text not null default 'not_applicable',
  status text not null default 'created',
  paid_at timestamptz,
  failure_message text,
  idempotency_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (tip_amount is null or tip_amount <= 1000)
);

create table public.referral_redemptions (
  id uuid primary key default gen_random_uuid(),
  service_visit_id uuid not null references public.service_visits(id),
  referral_credit_id uuid not null,
  status text not null check (status in ('reserved','consumed','restored','voided'))
);

-- Stubs required by complete_service_visit when prepaid_package_id is set.
create table public.prepaid_packages (
  id uuid primary key default gen_random_uuid(),
  remaining_visit_count int not null default 0
);

create table public.package_visit_usages (
  prepaid_package_id uuid not null references public.prepaid_packages(id),
  service_visit_id uuid not null unique references public.service_visits(id),
  visit_number smallint,
  primary key (prepaid_package_id, service_visit_id)
);

create table public.service_visit_notifications (
  id uuid primary key default gen_random_uuid(),
  service_visit_id uuid references public.service_visits(id),
  customer_id uuid not null references public.customers(id),
  notification_type text not null,
  channel text not null default 'email',
  state text not null default 'pending',
  idempotency_key text not null unique,
  scheduled_send_at timestamptz not null default now(),
  claimed_at timestamptz
);

create table public.financial_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_admin_user_id uuid not null references public.admin_users(id),
  actor_role text not null,
  action_type text not null,
  target_entity_type text not null,
  target_entity_id uuid not null,
  service_visit_id uuid,
  reason text,
  metadata jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- Production-equivalent payment freeze trigger (from 20261018090200).
create or replace function public.protect_service_visit_payments_financial_facts()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.tip_confirmed_at is not null then
    if (
        new.service_visit_id is distinct from old.service_visit_id
        or new.service_visit_pricing_id is distinct from old.service_visit_pricing_id
        or new.approved_amount is distinct from old.approved_amount
        or new.tip_basis_amount is distinct from old.tip_basis_amount
        or new.tip_selection_type is distinct from old.tip_selection_type
        or new.tip_percentage is distinct from old.tip_percentage
        or new.tip_amount is distinct from old.tip_amount
        or new.tax_amount is distinct from old.tax_amount
        or new.total_amount is distinct from old.total_amount
        or new.tip_confirmed_at is distinct from old.tip_confirmed_at
      )
      and not (
        current_setting('app.allow_payment_revision_reset', true) = 'true'
        and new.status = 'created'
        and new.tip_confirmed_at is null
      )
    then
      raise exception
        'service_visit_payments financial facts are immutable once tip_confirmed_at is set (id=%)', old.id;
    end if;
  end if;

  if old.stripe_payment_intent_id is not null
    and new.stripe_payment_intent_id is distinct from old.stripe_payment_intent_id
    and old.status is distinct from 'payment_failed'
    and not (current_setting('app.allow_payment_revision_reset', true) = 'true' and new.stripe_payment_intent_id is null)
    and not (current_setting('app.allow_payment_retry_intent_clear', true) = 'true' and new.stripe_payment_intent_id is null)
  then
    raise exception
      'service_visit_payments.stripe_payment_intent_id can only be replaced when the prior attempt is dead (status=payment_failed), or cleared via start_visit_pricing_revision/begin_visit_payment_retry; current status=% (id=%)', old.status, old.id;
  end if;

  return new;
end;
$$;

create trigger service_visit_payments_protect_financial_facts
before update on public.service_visit_payments
for each row execute function public.protect_service_visit_payments_financial_facts();

-- Production-equivalent pricing-after-completion freeze (estimated->confirmed blocked).
create or replace function public.protect_service_visit_pricing_after_completion()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_status text;
begin
  select status into v_status from public.service_visits where id = new.service_visit_id;
  if v_status = 'completed'
     and old.price_status = 'estimated'
     and new.price_status is distinct from old.price_status then
    raise exception 'service_visit_pricing cannot change price_status after visit completion';
  end if;
  return new;
end;
$$;

create trigger service_visit_pricing_protect_after_completion
before update on public.service_visit_pricing
for each row execute function public.protect_service_visit_pricing_after_completion();

-- Shared online claim (production shape) — used for outside vs online race.
create or replace function public.claim_visit_payment_attempt(
  p_service_visit_id uuid,
  p_stripe_customer_id text,
  p_stripe_payment_method_id text,
  p_card_brand text,
  p_card_last4 text
)
returns public.service_visit_payments
language plpgsql
set search_path = public
as $$
declare
  v_payment service_visit_payments;
begin
  perform pg_advisory_xact_lock(hashtextextended('visit_payment_claim:' || p_service_visit_id::text, 0));

  update service_visit_payments
    set payment_method_type = 'stripe_card',
        stripe_customer_id = p_stripe_customer_id,
        stripe_payment_method_id = p_stripe_payment_method_id,
        card_brand = p_card_brand,
        card_last4 = p_card_last4,
        tip_confirmed_at = now(),
        status = 'processing'
  where service_visit_id = p_service_visit_id
    and status = 'created'
    and tip_confirmed_at is null
  returning * into v_payment;

  if v_payment.id is null then
    raise exception 'not_eligible';
  end if;

  return v_payment;
end;
$$;

-- Apply inside an explicit transaction so SET LOCAL lock_timeout is effective
-- (Supabase also applies each migration inside a transaction).
BEGIN;
\i supabase/migrations/20261230120000_record_outside_payment.sql
COMMIT;

-- Re-apply migration (repeatable).
BEGIN;
\i supabase/migrations/20261230120000_record_outside_payment.sql
COMMIT;

-- ---------------------------------------------------------------------------
-- Seeds
-- ---------------------------------------------------------------------------
insert into public.admin_users(id, role, active) values
  ('11111111-1111-1111-1111-111111111111', 'owner_admin', true),
  ('22222222-2222-2222-2222-222222222222', 'operations', true),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'owner_admin', false);

insert into public.customers(id) values ('33333333-3333-3333-3333-333333333333');

insert into public.booking_orders(id, calculated_total, booking_type, frequency, pricing_snapshot, status)
values
  ('44444444-4444-4444-4444-444444444444', 435.00, 'normal', 'one_time', '{}', 'confirmed'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 435.00, 'normal', 'one_time', '{}', 'cancelled');

-- Happy path visit: $435 + $37 tax = $472
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'scheduled');

insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values
  ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'final_total_ready', 'pending', 'n1'),
  ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'reminder_24h', 'pending', 'n2'),
  ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'appointment_confirmed', 'pending', 'n3');

select public.record_outside_visit_payment_with_audit(
  '55555555-5555-5555-5555-555555555555',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  'ZL-TEST', 'private', null, true, 'outside-payment:55555555-5555-5555-5555-555555555555:v1'
);

do $$
declare
  v_payment public.service_visit_payments%rowtype;
  v_visit public.service_visits%rowtype;
  v_pending int;
  v_audit int;
begin
  select * into v_payment from service_visit_payments where service_visit_id = '55555555-5555-5555-5555-555555555555';
  select * into v_visit from service_visits where id = '55555555-5555-5555-5555-555555555555';
  if v_payment.total_amount <> 472 or v_payment.status <> 'paid' or v_payment.tax_source <> 'manual' then
    raise exception 'happy path payment mismatch: total=% status=% tax_source=%', v_payment.total_amount, v_payment.status, v_payment.tax_source;
  end if;
  if round(coalesce(v_payment.approved_amount, -1) + coalesce(v_payment.tax_amount, -1) + coalesce(v_payment.tip_amount, -1), 2) <> 472 then
    raise exception 'happy path outstanding mismatch';
  end if;
  if v_visit.status <> 'completed' or v_visit.review_request_suppressed is not true then
    raise exception 'happy path visit mismatch';
  end if;
  select count(*) into v_pending from service_visit_notifications
    where service_visit_id = '55555555-5555-5555-5555-555555555555'
      and notification_type in ('final_total_ready','reminder_24h','appointment_confirmed')
      and state = 'pending';
  if v_pending <> 0 then raise exception 'suppressible notifications not cancelled'; end if;
  select count(*) into v_audit from financial_audit_log where action_type = 'outside_payment_recorded';
  if v_audit <> 1 then raise exception 'expected 1 audit row, got %', v_audit; end if;
end $$;

-- Idempotent replay (same amounts)
select public.record_outside_visit_payment_with_audit(
  '55555555-5555-5555-5555-555555555555',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  'ZL-TEST', 'private', null, true, 'outside-payment:55555555-5555-5555-5555-555555555555:v1'
);

do $$
declare c1 int; a1 int;
begin
  select count(*) into c1 from service_visit_payments where service_visit_id = '55555555-5555-5555-5555-555555555555';
  select count(*) into a1 from financial_audit_log where action_type = 'outside_payment_recorded';
  if c1 <> 1 or a1 <> 1 then raise exception 'idempotent replay wrote duplicates payments=% audit=%', c1, a1; end if;
end $$;

-- Old online claim after outside settlement -> not_eligible
do $$
begin
  begin
    perform public.claim_visit_payment_attempt(
      '55555555-5555-5555-5555-555555555555', 'cus_1', 'pm_1', 'visa', '4242'
    );
    raise exception 'online claim should refuse after outside settlement';
  exception when others then
    if sqlerrm not like '%not_eligible%' then raise; end if;
  end;
end $$;

-- Operations admin rejected
do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      '55555555-5555-5555-5555-555555555555',
      '22222222-2222-2222-2222-222222222222',
      'zelle', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:ops'
    );
    raise exception 'operations admin should have been rejected';
  exception when others then
    if sqlerrm not like '%outside_payment_owner_required%' and sqlerrm not like '%outside_payment_already_settled%' then
      raise;
    end if;
  end;
end $$;

-- Inactive owner rejected
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('77777777-7777-7777-7777-777777777777', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'scheduled');

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      '77777777-7777-7777-7777-777777777777',
      'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
      'zelle', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:inactive'
    );
    raise exception 'inactive owner should have been rejected';
  exception when others then
    if sqlerrm not like '%outside_payment_actor_inactive%' then raise; end if;
  end;
end $$;

-- Cancelled booking rejected
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('88888888-8888-8888-8888-888888888888', '33333333-3333-3333-3333-333333333333', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'one_time', 'scheduled');

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      '88888888-8888-8888-8888-888888888888',
      '11111111-1111-1111-1111-111111111111',
      'zelle', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:cancelled-booking'
    );
    raise exception 'cancelled booking should have been rejected';
  exception when others then
    if sqlerrm not like '%outside_payment_booking_cancelled%' then raise; end if;
  end;
end $$;

-- Referral credit amount rejected
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('99999999-9999-9999-9999-999999999999', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = '99999999-9999-9999-9999-999999999999';
insert into public.service_visit_pricing (
  service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer,
  price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by
) values (
  '99999999-9999-9999-9999-999999999999', 'v1', 435, 435, 435,
  'confirmed', 'awaiting_payment', 435, now(), 'admin:1'
);
insert into public.service_visit_payments (
  service_visit_id, service_visit_pricing_id, approved_amount, referral_credit_amount, status
)
select '99999999-9999-9999-9999-999999999999', id, 435, 25, 'created'
from service_visit_pricing where service_visit_id = '99999999-9999-9999-9999-999999999999';

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      '99999999-9999-9999-9999-999999999999',
      '11111111-1111-1111-1111-111111111111',
      'cash', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:referral'
    );
    raise exception 'referral credit should have been rejected';
  exception when others then
    if sqlerrm not like '%outside_payment_referral_credit_present%' then raise; end if;
  end;
end $$;

-- Reserved referral redemption (credit amount 0 / no payment) rejected
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('a0a0a0a0-a0a0-a0a0-a0a0-a0a0a0a0a0a0', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'scheduled');
insert into public.referral_redemptions(service_visit_id, referral_credit_id, status)
values ('a0a0a0a0-a0a0-a0a0-a0a0-a0a0a0a0a0a0', 'b0b0b0b0-b0b0-b0b0-b0b0-b0b0b0b0b0b0', 'reserved');

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      'a0a0a0a0-a0a0-a0a0-a0a0-a0a0a0a0a0a0',
      '11111111-1111-1111-1111-111111111111',
      'zelle', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:reserved-referral'
    );
    raise exception 'reserved referral redemption should have been rejected';
  exception when others then
    if sqlerrm not like '%outside_payment_referral_credit_present%' then raise; end if;
  end;
end $$;

-- Consumed referral redemption rejected
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'scheduled');
insert into public.referral_redemptions(service_visit_id, referral_credit_id, status)
values ('a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1', 'b1b1b1b1-b1b1-b1b1-b1b1-b1b1b1b1b1b1', 'consumed');

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      'a1a1a1a1-a1a1-a1a1-a1a1-a1a1a1a1a1a1',
      '11111111-1111-1111-1111-111111111111',
      'zelle', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:consumed-referral'
    );
    raise exception 'consumed referral redemption should have been rejected';
  exception when others then
    if sqlerrm not like '%outside_payment_referral_credit_present%' then raise; end if;
  end;
end $$;

-- Restored redemption is allowed (no unresolved referral)
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'scheduled');
insert into public.referral_redemptions(service_visit_id, referral_credit_id, status)
values ('a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2', 'b2b2b2b2-b2b2-b2b2-b2b2-b2b2b2b2b2b2', 'restored');
select public.record_outside_visit_payment_with_audit(
  'a2a2a2a2-a2a2-a2a2-a2a2-a2a2a2a2a2a2',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:restored-referral'
);

-- Failed payment + tip confirmed messaging
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'completed');
update public.service_visits set completed_at = now(), work_finished_at = now() where id = 'c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1';
insert into public.service_visit_pricing (
  service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer,
  price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by
) values (
  'c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1', 'v1', 435, 435, 435,
  'confirmed', 'awaiting_payment', 435, now(), 'admin:1'
);
insert into public.service_visit_payments (
  service_visit_id, service_visit_pricing_id, approved_amount, status, stripe_payment_intent_id, tip_confirmed_at
)
select 'c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1', id, 435, 'payment_failed', 'pi_dead', now()
from service_visit_pricing where service_visit_id = 'c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1';

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      'c1c1c1c1-c1c1-c1c1-c1c1-c1c1c1c1c1c1',
      '11111111-1111-1111-1111-111111111111',
      'cash', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:failed'
    );
    raise exception 'payment_failed should have been rejected';
  exception when others then
    if sqlerrm not like '%outside_payment_payment_ineligible%' then raise; end if;
  end;
end $$;

insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('d2d2d2d2-d2d2-d2d2-d2d2-d2d2d2d2d2d2', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'completed');
update public.service_visits set completed_at = now(), work_finished_at = now() where id = 'd2d2d2d2-d2d2-d2d2-d2d2-d2d2d2d2d2d2';
insert into public.service_visit_pricing (
  service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer,
  price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by
) values (
  'd2d2d2d2-d2d2-d2d2-d2d2-d2d2d2d2d2d2', 'v1', 435, 435, 435,
  'confirmed', 'awaiting_payment', 435, now(), 'admin:1'
);
insert into public.service_visit_payments (
  service_visit_id, service_visit_pricing_id, approved_amount, status, tip_confirmed_at, tip_selection_type, tip_amount
)
select 'd2d2d2d2-d2d2-d2d2-d2d2-d2d2d2d2d2d2', id, 435, 'created', now(), 'custom', 0
from service_visit_pricing where service_visit_id = 'd2d2d2d2-d2d2-d2d2-d2d2-d2d2d2d2d2d2';

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      'd2d2d2d2-d2d2-d2d2-d2d2-d2d2d2d2d2d2',
      '11111111-1111-1111-1111-111111111111',
      'cash', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:tip-confirmed'
    );
    raise exception 'tip_confirmed should have been rejected';
  exception when others then
    if sqlerrm not like '%outside_payment_tip_confirmed%' then raise; end if;
  end;
end $$;

-- Forced audit failure rolls entire transaction back
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3';
insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values ('e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3', '33333333-3333-3333-3333-333333333333', 'reminder_24h', 'pending', 'rollback-reminder');

create or replace function public.financial_audit_log_force_fail()
returns trigger language plpgsql as $$
begin
  if new.action_type = 'outside_payment_recorded' and new.service_visit_id = 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3' then
    raise exception 'forced_audit_failure';
  end if;
  return new;
end;
$$;
create trigger financial_audit_log_force_fail_trg
before insert on public.financial_audit_log
for each row execute function public.financial_audit_log_force_fail();

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3',
      '11111111-1111-1111-1111-111111111111',
      'zelle', 435, 37, 0, 472, '2026-10-15',
      null, null, null, true, 'outside-payment:rollback'
    );
    raise exception 'forced audit failure should abort';
  exception when others then
    if sqlerrm not like '%forced_audit_failure%' then raise; end if;
  end;
end $$;

do $$
declare
  v_visit public.service_visits%rowtype;
  v_pay int;
  v_price int;
  v_pending int;
begin
  select * into v_visit from service_visits where id = 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3';
  select count(*) into v_pay from service_visit_payments where service_visit_id = 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3';
  select count(*) into v_price from service_visit_pricing where service_visit_id = 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3';
  select count(*) into v_pending from service_visit_notifications
    where service_visit_id = 'e3e3e3e3-e3e3-e3e3-e3e3-e3e3e3e3e3e3' and state = 'pending';
  if v_visit.status <> 'work_finished' or v_pay <> 0 or v_price <> 0 or v_pending <> 1 then
    raise exception 'rollback incomplete visit=% payments=% pricing=% pending=%', v_visit.status, v_pay, v_price, v_pending;
  end if;
end $$;

drop trigger financial_audit_log_force_fail_trg on public.financial_audit_log;
drop function public.financial_audit_log_force_fail();

-- ---------------------------------------------------------------------------
-- CP-24 round-2: completion race + notification insert suppress
-- ---------------------------------------------------------------------------

-- Outside settles first; complete_service_visit must return false and leave
-- pricing paid (no awaiting_payment downgrade).
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = 'c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0';
insert into public.service_visit_pricing (
  service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer,
  price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by
) values (
  'c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0', 'v1', 435, 435, 435,
  'confirmed', 'awaiting_completion', 435, now(), 'admin:1'
);
select public.record_outside_visit_payment_with_audit(
  'c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0:v1'
);

do $$
declare
  v_changed boolean;
  v_pricing public.service_visit_pricing%rowtype;
  v_pay public.service_visit_payments%rowtype;
begin
  select public.complete_service_visit('c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0') into v_changed;
  if v_changed is distinct from false then
    raise exception 'complete after outside settlement must return false, got %', v_changed;
  end if;
  select * into v_pricing from service_visit_pricing where service_visit_id = 'c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0';
  select * into v_pay from service_visit_payments where service_visit_id = 'c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0';
  if v_pricing.payment_status <> 'paid' then
    raise exception 'pricing must stay paid after outside+complete no-op, got %', v_pricing.payment_status;
  end if;
  if v_pay.status <> 'paid' or v_pay.tax_source <> 'manual' then
    raise exception 'payment must remain paid/manual';
  end if;
end $$;

-- Insert suppress trigger: completed / review_request / appointment_confirmed
-- must not insert after outside settlement; consent_required still inserts.
do $$
declare
  v_count int;
begin
  insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
  values
    ('c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0', '33333333-3333-3333-3333-333333333333', 'completed', 'pending', 'suppress-completed'),
    ('c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0', '33333333-3333-3333-3333-333333333333', 'review_request', 'pending', 'suppress-review'),
    ('c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0', '33333333-3333-3333-3333-333333333333', 'appointment_confirmed', 'pending', 'suppress-confirmed'),
    ('c0c0c0c0-c0c0-c0c0-c0c0-c0c0c0c0c0c0', '33333333-3333-3333-3333-333333333333', 'consent_required', 'pending', 'allow-consent');

  select count(*) into v_count from service_visit_notifications
    where idempotency_key in ('suppress-completed','suppress-review','suppress-confirmed');
  if v_count <> 0 then
    raise exception 'suppressible inserts after outside settlement should be dropped, got %', v_count;
  end if;
  select count(*) into v_count from service_visit_notifications where idempotency_key = 'allow-consent';
  if v_count <> 1 then
    raise exception 'consent_required must still insert after outside settlement';
  end if;
end $$;

-- Normal online completion (no outside settlement): awaiting_completion -> awaiting_payment
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('c1c0c1c0-c1c0-c1c0-c1c0-c1c0c1c0c1c0', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = 'c1c0c1c0-c1c0-c1c0-c1c0-c1c0c1c0c1c0';
insert into public.service_visit_pricing (
  service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer,
  price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by
) values (
  'c1c0c1c0-c1c0-c1c0-c1c0-c1c0c1c0c1c0', 'v1', 435, 435, 435,
  'confirmed', 'awaiting_completion', 435, now(), 'admin:1'
);

do $$
declare
  v_changed boolean;
  v_pricing public.service_visit_pricing%rowtype;
  v_visit public.service_visits%rowtype;
begin
  select public.complete_service_visit('c1c0c1c0-c1c0-c1c0-c1c0-c1c0c1c0c1c0') into v_changed;
  if v_changed is not true then
    raise exception 'normal completion must return true';
  end if;
  select * into v_visit from service_visits where id = 'c1c0c1c0-c1c0-c1c0-c1c0-c1c0c1c0c1c0';
  select * into v_pricing from service_visit_pricing where service_visit_id = 'c1c0c1c0-c1c0-c1c0-c1c0-c1c0c1c0c1c0';
  if v_visit.status <> 'completed' then raise exception 'visit not completed'; end if;
  if v_pricing.payment_status <> 'awaiting_payment' then
    raise exception 'normal completion should advance awaiting_completion -> awaiting_payment, got %', v_pricing.payment_status;
  end if;
  -- Idempotent second call
  select public.complete_service_visit('c1c0c1c0-c1c0-c1c0-c1c0-c1c0c1c0c1c0') into v_changed;
  if v_changed is not false then raise exception 'second completion must return false'; end if;
  if (select payment_status from service_visit_pricing where service_visit_id = 'c1c0c1c0-c1c0-c1c0-c1c0-c1c0c1c0c1c0') <> 'awaiting_payment' then
    raise exception 'idempotent completion must not change awaiting_payment';
  end if;
end $$;

-- Seed for concurrent races (driven by the shell wrapper)
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('66666666-6666-6666-6666-666666666666', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = '66666666-6666-6666-6666-666666666666';
insert into public.service_visit_pricing (
  service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer,
  price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by
) values (
  '66666666-6666-6666-6666-666666666666', 'v1', 435, 435, 435,
  'confirmed', 'awaiting_payment', 435, now(), 'admin:1'
);
insert into public.service_visit_payments (
  service_visit_id, service_visit_pricing_id, approved_amount, tip_selection_type, tip_amount, tip_selected_at, status
)
select '66666666-6666-6666-6666-666666666666', id, 435, 'none', 0, now(), 'created'
from service_visit_pricing where service_visit_id = '66666666-6666-6666-6666-666666666666';
insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values ('66666666-6666-6666-6666-666666666666', '33333333-3333-3333-3333-333333333333', 'reminder_24h', 'sending', 'race-reminder');

insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'scheduled');

-- Concurrent completion vs outside settlement seed (awaiting_completion)
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = 'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2';
insert into public.service_visit_pricing (
  service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer,
  price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by
) values (
  'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', 'v1', 435, 435, 435,
  'confirmed', 'awaiting_completion', 435, now(), 'admin:1'
);
insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values
  ('c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', '33333333-3333-3333-3333-333333333333', 'reminder_24h', 'pending', 'c2-reminder'),
  ('c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', '33333333-3333-3333-3333-333333333333', 'appointment_confirmed', 'pending', 'c2-confirmed');

-- Seeds for round-3 notification-insert-during-open-settlement races (shell).
-- r3commit: outside settlement commits while insert waits on visit_payment_claim.
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('a3000001-0000-4000-8000-000000000001', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = 'a3000001-0000-4000-8000-000000000001';

-- r3rollback: outside settlement rolls back; insert must succeed afterward.
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('a3000002-0000-4000-8000-000000000002', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = 'a3000002-0000-4000-8000-000000000002';

-- r3resend: claim_payment_link_resend during open outside settlement.
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('a3000003-0000-4000-8000-000000000003', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'completed');
update public.service_visits set completed_at = now(), work_finished_at = now() where id = 'a3000003-0000-4000-8000-000000000003';
insert into public.service_visit_pricing (
  service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer,
  price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by
) values (
  'a3000003-0000-4000-8000-000000000003', 'v1', 435, 435, 435,
  'confirmed', 'awaiting_payment', 435, now(), 'admin:1'
);

-- Unrelated visit: must not block while another visit holds visit_payment_claim.
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('a3000004-0000-4000-8000-000000000004', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'scheduled');

-- Normal unpaid resend still works (sequential).
select public.claim_payment_link_resend(
  'a3000003-0000-4000-8000-000000000003',
  '33333333-3333-3333-3333-333333333333',
  '33333333-3333-3333-3333-333333333333:a3000003-0000-4000-8000-000000000003:final_total_ready:email:resend:1',
  now(), 30, 3600, 3
);

do $$
declare
  v_state text;
begin
  select state into v_state from service_visit_notifications
    where idempotency_key = '33333333-3333-3333-3333-333333333333:a3000003-0000-4000-8000-000000000003:final_total_ready:email:resend:1';
  if v_state is distinct from 'sending' then
    raise exception 'normal unpaid resend should insert sending row, got %', v_state;
  end if;
end $$;

-- Clean the sequential resend row so concurrent R3c starts clean.
delete from service_visit_notifications
  where service_visit_id = 'a3000003-0000-4000-8000-000000000003';

select 'CP-24 PG17 sequential harness passed' as result;
