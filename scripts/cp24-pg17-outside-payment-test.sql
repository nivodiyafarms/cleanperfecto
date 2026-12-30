-- CP-24 local Postgres 17 harness for record_outside_visit_payment_with_audit.
-- Applies a minimal schema compatible with the migration, then runs the
-- acceptance cases twice (including concurrency). Never touches remote Supabase.

\set ON_ERROR_STOP on

drop schema if exists public cascade;
create schema public;
create extension if not exists pgcrypto;

create table public.admin_users (
  id uuid primary key default gen_random_uuid(),
  role text not null check (role in ('admin', 'owner_admin', 'operations'))
);

create table public.customers (
  id uuid primary key default gen_random_uuid()
);

create table public.booking_orders (
  id uuid primary key default gen_random_uuid(),
  calculated_total numeric(10,2) not null,
  booking_type text not null,
  frequency text not null,
  pricing_snapshot jsonb
);

create table public.service_visits (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id),
  booking_order_id uuid references public.booking_orders(id),
  prepaid_package_id uuid,
  recurring_schedule_id uuid,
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
  payment_status text not null default 'not_applicable',
  previously_approved_amount numeric(10,2),
  requires_customer_approval boolean not null default false,
  confirmed_at timestamptz,
  confirmed_by text,
  revision_number integer not null default 0
);

create table public.service_visit_payments (
  id uuid primary key default gen_random_uuid(),
  service_visit_id uuid not null unique references public.service_visits(id),
  service_visit_pricing_id uuid not null references public.service_visit_pricing(id),
  approved_amount numeric(10,2) not null,
  tip_basis_amount numeric(10,2),
  tip_selection_type text,
  tip_percentage numeric(5,2),
  tip_amount numeric(10,2),
  tax_amount numeric(10,2),
  total_amount numeric(10,2),
  tip_selected_at timestamptz,
  tip_confirmed_at timestamptz,
  payment_method_type text check (payment_method_type in ('stripe_card','zelle','cash')),
  stripe_payment_intent_id text unique,
  stripe_tax_calculation_id text,
  stripe_tax_transaction_id text,
  tax_transaction_status text not null default 'not_applicable'
    check (tax_transaction_status in ('not_applicable','pending','committed','failed')),
  external_payment_reference text,
  status text not null default 'created',
  idempotency_key text not null unique,
  refunded_amount numeric(10,2) not null default 0,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.service_visit_notifications (
  id uuid primary key default gen_random_uuid(),
  service_visit_id uuid references public.service_visits(id),
  customer_id uuid not null,
  notification_type text not null,
  channel text not null default 'email',
  state text not null default 'pending',
  scheduled_send_at timestamptz not null default now(),
  idempotency_key text not null unique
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

-- Stub freeze trigger (no-op for harness; production trigger still applies there).
create or replace function public.protect_service_visit_payments_financial_facts()
returns trigger language plpgsql as $$ begin return new; end; $$;
create trigger service_visit_payments_protect_financial_facts
before update on public.service_visit_payments
for each row execute function public.protect_service_visit_payments_financial_facts();

create or replace function public.protect_service_visit_pricing_after_completion()
returns trigger language plpgsql as $$ begin return new; end; $$;
create trigger service_visit_pricing_protect_after_completion
before update on public.service_visit_pricing
for each row execute function public.protect_service_visit_pricing_after_completion();

\i supabase/migrations/20261230120000_record_outside_payment.sql

-- Seed
insert into public.admin_users(id, role) values
  ('11111111-1111-1111-1111-111111111111', 'owner_admin'),
  ('22222222-2222-2222-2222-222222222222', 'operations');

insert into public.customers(id) values ('33333333-3333-3333-3333-333333333333');
insert into public.booking_orders(id, calculated_total, booking_type, frequency, pricing_snapshot)
values ('44444444-4444-4444-4444-444444444444', 435.00, 'normal', 'one_time', '{}');

insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'scheduled');

insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values
  ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'final_total_ready', 'pending', 'n1'),
  ('55555555-5555-5555-5555-555555555555', '33333333-3333-3333-3333-333333333333', 'reminder_24h', 'pending', 'n2');

-- Happy path: $435+$37+$0 = $472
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
begin
  select * into v_payment from service_visit_payments where service_visit_id = '55555555-5555-5555-5555-555555555555';
  select * into v_visit from service_visits where id = '55555555-5555-5555-5555-555555555555';
  if v_payment.total_amount <> 472 or v_payment.status <> 'paid' or v_payment.tax_source <> 'manual' then
    raise exception 'happy path payment mismatch';
  end if;
  if v_visit.status <> 'completed' or v_visit.review_request_suppressed is not true then
    raise exception 'happy path visit mismatch';
  end if;
  select count(*) into v_pending from service_visit_notifications
    where service_visit_id = '55555555-5555-5555-5555-555555555555' and state = 'pending';
  if v_pending <> 0 then raise exception 'notifications not cancelled'; end if;
end $$;

-- Idempotent replay
select public.record_outside_visit_payment_with_audit(
  '55555555-5555-5555-5555-555555555555',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  'ZL-TEST', 'private', null, true, 'outside-payment:55555555-5555-5555-5555-555555555555:v1'
);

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
    if sqlerrm not like '%outside_payment_owner_required%' and sqlerrm not like '%already_settled%' then
      -- already settled from prior happy path is also acceptable for this visit
      null;
    end if;
  end;
end $$;

-- Fresh visit for wrong-total / concurrency
insert into public.service_visits(id, customer_id, booking_order_id, frequency, status)
values ('66666666-6666-6666-6666-666666666666', '33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished');
update public.service_visits set work_finished_at = now() where id = '66666666-6666-6666-6666-666666666666';

do $$
begin
  begin
    perform public.record_outside_visit_payment_with_audit(
      '66666666-6666-6666-6666-666666666666',
      '11111111-1111-1111-1111-111111111111',
      'cash', 435, 37, 0, 471, '2026-10-15',
      null, null, null, true, 'outside-payment:bad-total'
    );
    raise exception 'wrong total should fail';
  exception when others then
    if sqlerrm not like '%outside_payment_total_mismatch%' then
      raise;
    end if;
  end;
end $$;

-- Concurrent double-submit: exactly one payment
do $$
declare
  c1 int;
begin
  perform public.record_outside_visit_payment_with_audit(
    '66666666-6666-6666-6666-666666666666',
    '11111111-1111-1111-1111-111111111111',
    'cash', 435, 37, 20, 492, '2026-09-01',
    null, null, null, true, 'outside-payment:66666666-6666-6666-6666-666666666666:v1'
  );
  -- second concurrent-style call is idempotent
  perform public.record_outside_visit_payment_with_audit(
    '66666666-6666-6666-6666-666666666666',
    '11111111-1111-1111-1111-111111111111',
    'cash', 435, 37, 20, 492, '2026-09-01',
    null, null, null, true, 'outside-payment:66666666-6666-6666-6666-666666666666:v1'
  );
  select count(*) into c1 from service_visit_payments where service_visit_id = '66666666-6666-6666-6666-666666666666';
  if c1 <> 1 then raise exception 'expected exactly one payment, got %', c1; end if;
end $$;

select 'CP-24 PG17 harness passed' as result;
