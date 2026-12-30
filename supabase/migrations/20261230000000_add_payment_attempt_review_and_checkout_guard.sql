-- ============================================================================
-- Migration: payment review evidence and atomic checkout guard
-- PREPARED FOR REVIEW. Do not apply to any database without separate approval.
--
-- Ordering: intentionally later than 20261229230000 (PR #40, attribution).
-- Run docs/payment-safety-precheck.sql first.
--
-- Additive: no existing row is rewritten and no existing column, status
-- value, grant or policy is removed. The only relaxation is that
-- stripe_checkout_session_id may be null while an attempt is reserved.
-- ============================================================================

alter table public.payment_attempts
  add column checkout_idempotency_key text,
  add column checkout_request_params jsonb,
  add column review_required_at timestamptz,
  add column review_reason_code text,
  add column received_amount numeric(12, 2),
  add column received_subtotal numeric(12, 2),
  add column received_tax numeric(12, 2),
  add column received_currency text,
  add column received_at timestamptz,
  add column received_stripe_customer_id text;

alter table public.payment_attempts
  alter column stripe_checkout_session_id drop not null;

alter table public.payment_attempts
  add constraint payment_attempts_checkout_idempotency_key_key
    unique (checkout_idempotency_key),
  add constraint payment_attempts_reservation_check check (
    (checkout_idempotency_key is null) = (checkout_request_params is null)
    and (checkout_request_params is null or jsonb_typeof(checkout_request_params) = 'object')
    and (
      stripe_checkout_session_id is not null
      or (checkout_idempotency_key is not null and status in ('created', 'canceled'))
    )
  ),
  add constraint payment_attempts_review_reason_check check (
    review_reason_code is null or review_reason_code in (
      'booking_mismatch',
      'customer_mismatch',
      'invalid_booking',
      'missing_payment_details',
      'currency_mismatch',
      'authorization_mismatch',
      'amount_mismatch',
      'unauthorized_adjustment',
      'total_mismatch',
      'received_amount_mismatch',
      'offer_window_mismatch',
      'duplicate_settlement'
    )
  ),
  -- A held attempt stays 'processing', so existing agreed-quote claim
  -- functions and earlier application versions keep treating it as live.
  add constraint payment_attempts_review_state_check check (
    (review_required_at is null) = (review_reason_code is null)
    and (review_required_at is null or (status = 'processing' and received_at is not null))
  );

comment on column public.payment_attempts.checkout_idempotency_key is
  'Stripe idempotency key reserved before the Checkout Session is created. Null on attempts created before this migration.';
comment on column public.payment_attempts.checkout_request_params is
  'Exact Stripe Checkout create parameters, including expires_at. Write-once; retries replay them unchanged.';
comment on column public.payment_attempts.review_required_at is
  'Non-null means settlement validation failed and an administrator must review. Write-once.';
comment on column public.payment_attempts.received_amount is
  'Amount Stripe reports as actually received (PaymentIntent amount_received, else session amount_total). Null for setup mode.';

-- One live guarded attempt per booking, whatever its method or amount.
-- Legacy rows and review rows sit outside the index so that historical
-- data cannot block this migration and received funds can always be
-- recorded; the insert guard below still counts them.
create unique index payment_attempts_one_live_per_booking_idx
  on public.payment_attempts (booking_order_id)
  where checkout_idempotency_key is not null
    and review_required_at is null
    and status in ('created', 'processing', 'completed');

create index payment_attempts_review_required_idx
  on public.payment_attempts (review_required_at desc)
  where review_required_at is not null;

create function public.guard_payment_attempt()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_quote_id uuid;
begin
  if tg_op = 'INSERT' or (old.review_required_at is null and new.review_required_at is not null) then
    select b.quote_request_id into v_quote_id
    from public.booking_orders b
    where b.id = new.booking_order_id;

    -- Serializes reservations and new reviews for the same quote.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('payment_attempts:' || coalesce(v_quote_id, new.booking_order_id)::text, 0)
    );
  end if;

  if tg_op = 'INSERT' then
    if exists (
      select 1
      from public.payment_attempts p
      join public.booking_orders b on b.id = p.booking_order_id
      where b.quote_request_id = v_quote_id
        and p.review_required_at is not null
    ) then
      raise exception 'PAYMENT_REVIEW_REQUIRED' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.payment_attempts p
      where p.booking_order_id = new.booking_order_id
        and p.status in ('created', 'processing', 'completed')
    ) then
      raise exception 'CHECKOUT_ATTEMPT_ACTIVE' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if new.checkout_idempotency_key is distinct from old.checkout_idempotency_key
     or new.checkout_request_params is distinct from old.checkout_request_params then
    raise exception 'CHECKOUT_RESERVATION_IMMUTABLE' using errcode = 'P0001';
  end if;

  if old.checkout_idempotency_key is not null
     and old.stripe_checkout_session_id is not null
     and new.stripe_checkout_session_id is distinct from old.stripe_checkout_session_id then
    raise exception 'CHECKOUT_RESERVATION_IMMUTABLE' using errcode = 'P0001';
  end if;

  if old.review_required_at is not null and (
    new.review_required_at, new.review_reason_code, new.received_amount, new.received_subtotal,
    new.received_tax, new.received_currency, new.received_at, new.received_stripe_customer_id,
    new.stripe_payment_intent_id, new.stripe_setup_intent_id, new.stripe_checkout_session_id,
    new.booking_order_id
  ) is distinct from (
    old.review_required_at, old.review_reason_code, old.received_amount, old.received_subtotal,
    old.received_tax, old.received_currency, old.received_at, old.received_stripe_customer_id,
    old.stripe_payment_intent_id, old.stripe_setup_intent_id, old.stripe_checkout_session_id,
    old.booking_order_id
  ) then
    raise exception 'PAYMENT_REVIEW_IMMUTABLE' using errcode = 'P0001';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_payment_attempt() from public, anon, authenticated;

create trigger payment_attempts_guard
before insert or update on public.payment_attempts
for each row execute function public.guard_payment_attempt();
