-- ============================================================================
-- Migration: payment review evidence and atomic checkout guard
-- PREPARED FOR REVIEW. Do not apply to any database without separate approval.
--
-- Ordering: immediately after 20261229230000 (PR #40, attribution).
-- Run docs/payment-safety-precheck.sql first.
-- Deploy checkout must contain both 20261229230000 (already applied on
-- Preview) and this file, in that order, before application.
--
-- Additive and safely repeatable: existing rows, grants, policies and RLS
-- are preserved. No historical backfill. The only relaxation is that
-- stripe_checkout_session_id may be null while an attempt is reserved.
-- If an object already exists with an incompatible definition, this file
-- fails rather than silently accepting it.
-- ============================================================================

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------

do $add_columns$
declare
  r record;
begin
  for r in
    select * from (values
      ('checkout_idempotency_key', 'text', 'text'),
      ('checkout_request_params', 'jsonb', 'jsonb'),
      ('review_required_at', 'timestamptz', 'timestamp with time zone'),
      ('review_reason_code', 'text', 'text'),
      ('received_amount', 'numeric(12, 2)', 'numeric'),
      ('received_subtotal', 'numeric(12, 2)', 'numeric'),
      ('received_tax', 'numeric(12, 2)', 'numeric'),
      ('received_currency', 'text', 'text'),
      ('received_at', 'timestamptz', 'timestamp with time zone'),
      ('received_stripe_customer_id', 'text', 'text')
    ) as t(col, ddl_type, info_type)
  loop
    if not exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'payment_attempts'
        and column_name = r.col
    ) then
      execute format('alter table public.payment_attempts add column %I %s', r.col, r.ddl_type);
    elsif exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = 'payment_attempts'
        and column_name = r.col
        and data_type is distinct from r.info_type
    ) then
      raise exception
        'payment_attempts.% exists with an incompatible type (expected %)',
        r.col, r.info_type;
    end if;
  end loop;
end
$add_columns$;

do $nullable_session$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'payment_attempts'
      and column_name = 'stripe_checkout_session_id'
      and is_nullable = 'NO'
  ) then
    alter table public.payment_attempts
      alter column stripe_checkout_session_id drop not null;
  end if;
end
$nullable_session$;

-- ---------------------------------------------------------------------------
-- Constraints (create if missing; refuse an incompatible existing definition)
-- ---------------------------------------------------------------------------

do $ensure_constraints$
declare
  v_name text;
  v_expected text;
  v_actual text;
begin
  -- Unique idempotency key
  v_name := 'payment_attempts_checkout_idempotency_key_key';
  v_expected := 'UNIQUE (checkout_idempotency_key)';
  select pg_get_constraintdef(c.oid) into v_actual
  from pg_constraint c
  where c.conrelid = 'public.payment_attempts'::regclass and c.conname = v_name;
  if v_actual is null then
    alter table public.payment_attempts
      add constraint payment_attempts_checkout_idempotency_key_key
        unique (checkout_idempotency_key);
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'constraint %s exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_name, v_expected, v_actual
      );
  end if;

  -- Reservation shape
  v_name := 'payment_attempts_reservation_check';
  v_expected := $chk$CHECK ((((checkout_idempotency_key IS NULL) = (checkout_request_params IS NULL)) AND ((checkout_request_params IS NULL) OR (jsonb_typeof(checkout_request_params) = 'object'::text)) AND ((stripe_checkout_session_id IS NOT NULL) OR ((checkout_idempotency_key IS NOT NULL) AND (status = ANY (ARRAY['created'::text, 'canceled'::text]))))))$chk$;
  select pg_get_constraintdef(c.oid) into v_actual
  from pg_constraint c
  where c.conrelid = 'public.payment_attempts'::regclass and c.conname = v_name;
  if v_actual is null then
    alter table public.payment_attempts
      add constraint payment_attempts_reservation_check check (
        (checkout_idempotency_key is null) = (checkout_request_params is null)
        and (checkout_request_params is null or jsonb_typeof(checkout_request_params) = 'object')
        and (
          stripe_checkout_session_id is not null
          or (checkout_idempotency_key is not null and status in ('created', 'canceled'))
        )
      );
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'constraint %s exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_name, v_expected, v_actual
      );
  end if;

  -- Bounded review reason codes
  v_name := 'payment_attempts_review_reason_check';
  v_expected := $chk$CHECK (((review_reason_code IS NULL) OR (review_reason_code = ANY (ARRAY['booking_mismatch'::text, 'customer_mismatch'::text, 'invalid_booking'::text, 'missing_payment_details'::text, 'currency_mismatch'::text, 'authorization_mismatch'::text, 'amount_mismatch'::text, 'unauthorized_adjustment'::text, 'total_mismatch'::text, 'received_amount_mismatch'::text, 'offer_window_mismatch'::text, 'duplicate_settlement'::text]))))$chk$;
  select pg_get_constraintdef(c.oid) into v_actual
  from pg_constraint c
  where c.conrelid = 'public.payment_attempts'::regclass and c.conname = v_name;
  if v_actual is null then
    alter table public.payment_attempts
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
      );
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'constraint %s exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_name, v_expected, v_actual
      );
  end if;

  -- A held attempt stays 'processing', so existing agreed-quote claim
  -- functions and earlier application versions keep treating it as live.
  v_name := 'payment_attempts_review_state_check';
  v_expected := $chk$CHECK ((((review_required_at IS NULL) = (review_reason_code IS NULL)) AND ((review_required_at IS NULL) OR ((status = 'processing'::text) AND (received_at IS NOT NULL)))))$chk$;
  select pg_get_constraintdef(c.oid) into v_actual
  from pg_constraint c
  where c.conrelid = 'public.payment_attempts'::regclass and c.conname = v_name;
  if v_actual is null then
    alter table public.payment_attempts
      add constraint payment_attempts_review_state_check check (
        (review_required_at is null) = (review_reason_code is null)
        and (review_required_at is null or (status = 'processing' and received_at is not null))
      );
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'constraint %s exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_name, v_expected, v_actual
      );
  end if;
end
$ensure_constraints$;

comment on column public.payment_attempts.checkout_idempotency_key is
  'Stripe idempotency key reserved before the Checkout Session is created. Null on attempts created before this migration.';
comment on column public.payment_attempts.checkout_request_params is
  'Exact Stripe Checkout create parameters, including expires_at. Write-once; retries replay them unchanged.';
comment on column public.payment_attempts.review_required_at is
  'Non-null means settlement validation failed and an administrator must review. Write-once.';
comment on column public.payment_attempts.received_amount is
  'Amount Stripe reports as actually received (PaymentIntent amount_received, else session amount_total). Null for setup mode.';

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

-- One live guarded attempt per booking, whatever its method or amount.
-- Legacy rows and review rows sit outside the index so that historical
-- data cannot block this migration and received funds can always be
-- recorded; the insert guard below still counts them.
do $ensure_indexes$
declare
  v_name text;
  v_expected text;
  v_actual text;
begin
  v_name := 'payment_attempts_one_live_per_booking_idx';
  v_expected := 'CREATE UNIQUE INDEX payment_attempts_one_live_per_booking_idx ON public.payment_attempts USING btree (booking_order_id) WHERE ((checkout_idempotency_key IS NOT NULL) AND (review_required_at IS NULL) AND (status = ANY (ARRAY[''created''::text, ''processing''::text, ''completed''::text])))';
  select indexdef into v_actual from pg_indexes
  where schemaname = 'public' and indexname = v_name;
  if v_actual is null then
    create unique index payment_attempts_one_live_per_booking_idx
      on public.payment_attempts (booking_order_id)
      where checkout_idempotency_key is not null
        and review_required_at is null
        and status in ('created', 'processing', 'completed');
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'index %s exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_name, v_expected, v_actual
      );
  end if;

  v_name := 'payment_attempts_review_required_idx';
  v_expected := 'CREATE INDEX payment_attempts_review_required_idx ON public.payment_attempts USING btree (review_required_at DESC) WHERE (review_required_at IS NOT NULL)';
  select indexdef into v_actual from pg_indexes
  where schemaname = 'public' and indexname = v_name;
  if v_actual is null then
    create index payment_attempts_review_required_idx
      on public.payment_attempts (review_required_at desc)
      where review_required_at is not null;
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'index %s exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_name, v_expected, v_actual
      );
  end if;
end
$ensure_indexes$;

-- ---------------------------------------------------------------------------
-- Guard function + trigger
-- ---------------------------------------------------------------------------

create or replace function public.guard_payment_attempt()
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

do $verify_function$
declare
  v_actual text;
  v_security text;
  v_search_path text;
begin
  select pg_get_functiondef('public.guard_payment_attempt()'::regprocedure) into v_actual;
  if v_actual is null then
    raise exception 'function public.guard_payment_attempt() was not created';
  end if;
  if position('PAYMENT_REVIEW_REQUIRED' in v_actual) = 0
     or position('CHECKOUT_ATTEMPT_ACTIVE' in v_actual) = 0
     or position('CHECKOUT_RESERVATION_IMMUTABLE' in v_actual) = 0
     or position('PAYMENT_REVIEW_IMMUTABLE' in v_actual) = 0
     or position('pg_advisory_xact_lock' in v_actual) = 0
     or position('hashtextextended' in v_actual) = 0 then
    raise exception 'function public.guard_payment_attempt() is missing required guard logic';
  end if;

  select p.prosecdef::text, array_to_string(p.proconfig, ',')
  into v_security, v_search_path
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'guard_payment_attempt';

  if v_security is distinct from 'false' then
    raise exception 'function public.guard_payment_attempt() must be SECURITY INVOKER';
  end if;
  if coalesce(v_search_path, '') not like '%search_path=%' then
    raise exception 'function public.guard_payment_attempt() must set search_path';
  end if;
end
$verify_function$;

revoke all on function public.guard_payment_attempt() from public, anon, authenticated;

do $ensure_trigger$
declare
  v_actual text;
  v_expected text := 'CREATE TRIGGER payment_attempts_guard BEFORE INSERT OR UPDATE ON public.payment_attempts FOR EACH ROW EXECUTE FUNCTION guard_payment_attempt()';
begin
  select pg_get_triggerdef(t.oid) into v_actual
  from pg_trigger t
  where t.tgrelid = 'public.payment_attempts'::regclass
    and t.tgname = 'payment_attempts_guard'
    and not t.tgisinternal;

  if v_actual is null then
    create trigger payment_attempts_guard
    before insert or update on public.payment_attempts
    for each row execute function public.guard_payment_attempt();
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'trigger payment_attempts_guard exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_expected, v_actual
      );
  end if;
end
$ensure_trigger$;
