-- ============================================================================
-- Migration: payment review evidence, atomic checkout guard, and resolution ledger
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
--
-- Resolution ledger: payment_attempt_review_resolutions is append-only.
-- One terminal resolution per held attempt. Original review evidence on
-- payment_attempts is never cleared. Resolved reviews do not block the quote.
-- ============================================================================

set local lock_timeout = '5s';

-- ---------------------------------------------------------------------------
-- Columns (create if missing; validate type / precision / nullability)
-- ---------------------------------------------------------------------------

do $add_columns$
declare
  r record;
  v_data_type text;
  v_udt text;
  v_precision integer;
  v_scale integer;
  v_nullable text;
begin
  for r in
    select * from (values
      ('checkout_idempotency_key', 'text', 'text', null::int, null::int, 'YES'),
      ('checkout_request_params', 'jsonb', 'jsonb', null::int, null::int, 'YES'),
      ('review_required_at', 'timestamptz', 'timestamp with time zone', null::int, null::int, 'YES'),
      ('review_reason_code', 'text', 'text', null::int, null::int, 'YES'),
      ('received_amount', 'numeric(12, 2)', 'numeric', 12, 2, 'YES'),
      ('received_subtotal', 'numeric(12, 2)', 'numeric', 12, 2, 'YES'),
      ('received_tax', 'numeric(12, 2)', 'numeric', 12, 2, 'YES'),
      ('received_currency', 'text', 'text', null::int, null::int, 'YES'),
      ('received_at', 'timestamptz', 'timestamp with time zone', null::int, null::int, 'YES'),
      ('received_stripe_customer_id', 'text', 'text', null::int, null::int, 'YES')
    ) as t(col, ddl_type, info_type, prec, scale, nullable)
  loop
    select c.data_type, c.udt_name, c.numeric_precision, c.numeric_scale, c.is_nullable
      into v_data_type, v_udt, v_precision, v_scale, v_nullable
    from information_schema.columns c
    where c.table_schema = 'public'
      and c.table_name = 'payment_attempts'
      and c.column_name = r.col;

    if v_data_type is null then
      execute format('alter table public.payment_attempts add column %I %s', r.col, r.ddl_type);
    else
      if v_data_type is distinct from r.info_type then
        raise exception
          'payment_attempts.% exists with an incompatible type (expected %, found %)',
          r.col, r.info_type, v_data_type;
      end if;
      if r.prec is not null and (v_precision is distinct from r.prec or v_scale is distinct from r.scale) then
        raise exception
          'payment_attempts.% exists with incompatible precision/scale (expected %/%, found %/%)',
          r.col, r.prec, r.scale, v_precision, v_scale;
      end if;
      if v_nullable is distinct from r.nullable then
        raise exception
          'payment_attempts.% exists with incompatible nullability (expected %, found %)',
          r.col, r.nullable, v_nullable;
      end if;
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

  -- Held attempts keep review evidence forever. Status may leave processing
  -- only through resolve_payment_attempt_review (enforced by the guard).
  v_name := 'payment_attempts_review_state_check';
  v_expected := $chk$CHECK ((((review_required_at IS NULL) = (review_reason_code IS NULL)) AND ((review_required_at IS NULL) OR ((received_at IS NOT NULL) AND (status = ANY (ARRAY['processing'::text, 'completed'::text, 'canceled'::text]))))))$chk$;
  select pg_get_constraintdef(c.oid) into v_actual
  from pg_constraint c
  where c.conrelid = 'public.payment_attempts'::regclass and c.conname = v_name;
  if v_actual is null then
    alter table public.payment_attempts
      add constraint payment_attempts_review_state_check check (
        (review_required_at is null) = (review_reason_code is null)
        and (
          review_required_at is null
          or (
            received_at is not null
            and status in ('processing', 'completed', 'canceled')
          )
        )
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
  'Non-null means settlement validation failed. Write-once evidence. An unresolved hold blocks the quote until a terminal resolution row exists.';
comment on column public.payment_attempts.received_amount is
  'Amount Stripe reports as actually received (PaymentIntent amount_received, else session amount_total). Null for setup mode.';

-- ---------------------------------------------------------------------------
-- Indexes
-- ---------------------------------------------------------------------------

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

  -- Unresolved holds only (resolved attempts leave this index via status /
  -- ledger checks in application queries; the partial predicate stays on
  -- review_required_at for evidence lookup).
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
-- Resolution ledger (append-only; one terminal resolution per attempt)
-- ---------------------------------------------------------------------------

do $create_resolutions$
begin
  if to_regclass('public.payment_attempt_review_resolutions') is null then
    create table public.payment_attempt_review_resolutions (
      id uuid primary key default gen_random_uuid(),
      payment_attempt_id uuid not null references public.payment_attempts (id),
      resolution_type text not null,
      reason text not null,
      resolved_by_admin_user_id uuid not null,
      resolved_at timestamptz not null default now(),
      stripe_payment_intent_id text,
      stripe_refund_id text,
      stripe_setup_intent_id text,
      verified_amount numeric(12, 2),
      verified_currency text,
      constraint payment_attempt_review_resolutions_type_check check (
        resolution_type in ('payment_verified', 'payment_refunded', 'setup_discarded')
      ),
      constraint payment_attempt_review_resolutions_reason_check check (
        char_length(btrim(reason)) between 1 and 2000
      ),
      constraint payment_attempt_review_resolutions_refs_check check (
        (
          resolution_type = 'payment_verified'
          and stripe_payment_intent_id is not null
          and stripe_refund_id is null
          and verified_amount is not null
          and verified_currency is not null
        )
        or (
          resolution_type = 'payment_refunded'
          and stripe_payment_intent_id is not null
          and stripe_refund_id is not null
          and verified_amount is not null
          and verified_currency is not null
        )
        or (
          resolution_type = 'setup_discarded'
          and stripe_refund_id is null
          and (
            verified_amount is null
            or verified_amount = 0
          )
        )
      )
    );
  end if;
end
$create_resolutions$;

comment on table public.payment_attempt_review_resolutions is
  'Append-only terminal resolutions for held payment_attempts. One row per attempt. Never deletes or overwrites review evidence on payment_attempts.';

do $ensure_resolution_unique$
declare
  v_actual text;
  v_expected text := 'CREATE UNIQUE INDEX payment_attempt_review_resolutions_one_per_attempt_idx ON public.payment_attempt_review_resolutions USING btree (payment_attempt_id)';
begin
  select indexdef into v_actual from pg_indexes
  where schemaname = 'public' and indexname = 'payment_attempt_review_resolutions_one_per_attempt_idx';
  if v_actual is null then
    create unique index payment_attempt_review_resolutions_one_per_attempt_idx
      on public.payment_attempt_review_resolutions (payment_attempt_id);
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'index payment_attempt_review_resolutions_one_per_attempt_idx exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_expected, v_actual
      );
  end if;
end
$ensure_resolution_unique$;

do $ensure_resolution_rls$
begin
  alter table public.payment_attempt_review_resolutions enable row level security;
  revoke all privileges on table public.payment_attempt_review_resolutions from public, anon, authenticated;
  grant select, insert on table public.payment_attempt_review_resolutions to service_role;
  -- No update/delete grant — append-only.
end
$ensure_resolution_rls$;

-- Append-only: refuse UPDATE/DELETE on the ledger.
do $ensure_resolution_immutability$
begin
  if to_regprocedure('public.forbid_payment_attempt_review_resolution_mutation()') is null then
    create function public.forbid_payment_attempt_review_resolution_mutation()
    returns trigger
    language plpgsql
    security invoker
    set search_path = ''
    as $fn$
    begin
      raise exception 'PAYMENT_REVIEW_RESOLUTION_IMMUTABLE' using errcode = 'P0001';
    end;
    $fn$;
  else
    if position(
      'PAYMENT_REVIEW_RESOLUTION_IMMUTABLE'
      in pg_get_functiondef('public.forbid_payment_attempt_review_resolution_mutation()'::regprocedure)
    ) = 0 then
      raise exception
        'function public.forbid_payment_attempt_review_resolution_mutation() exists with an incompatible definition';
    end if;
  end if;
end
$ensure_resolution_immutability$;

revoke all on function public.forbid_payment_attempt_review_resolution_mutation() from public, anon, authenticated;

do $ensure_resolution_trigger$
declare
  v_actual text;
  v_expected text := 'CREATE TRIGGER payment_attempt_review_resolutions_immutable BEFORE DELETE OR UPDATE ON public.payment_attempt_review_resolutions FOR EACH ROW EXECUTE FUNCTION forbid_payment_attempt_review_resolution_mutation()';
begin
  select pg_get_triggerdef(t.oid) into v_actual
  from pg_trigger t
  where t.tgrelid = 'public.payment_attempt_review_resolutions'::regclass
    and t.tgname = 'payment_attempt_review_resolutions_immutable'
    and not t.tgisinternal;

  if v_actual is null then
    create trigger payment_attempt_review_resolutions_immutable
    before update or delete on public.payment_attempt_review_resolutions
    for each row execute function public.forbid_payment_attempt_review_resolution_mutation();
  elsif v_actual is distinct from v_expected then
    raise exception '%',
      format(
        E'trigger payment_attempt_review_resolutions_immutable exists with an incompatible definition\nExpected: %s\nActual:   %s',
        v_expected, v_actual
      );
  end if;
end
$ensure_resolution_trigger$;

-- ---------------------------------------------------------------------------
-- Guard function (create if missing; refuse incompatible existing body)
-- ---------------------------------------------------------------------------

do $ensure_guard$
declare
  v_actual text;
  v_security text;
  v_search_path text;
begin
  if to_regprocedure('public.guard_payment_attempt()') is null then
    create function public.guard_payment_attempt()
    returns trigger
    language plpgsql
    security invoker
    set search_path = ''
    as $fn$
    declare
      v_quote_id uuid;
      v_resolution_type text;
    begin
      if tg_op = 'INSERT'
         or (old.review_required_at is null and new.review_required_at is not null)
         or (old.review_required_at is not null and new.status is distinct from old.status) then
        select b.quote_request_id into v_quote_id
        from public.booking_orders b
        where b.id = new.booking_order_id;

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
            and not exists (
              select 1
              from public.payment_attempt_review_resolutions r
              where r.payment_attempt_id = p.id
            )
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

      if old.review_required_at is not null and new.status is distinct from old.status then
        select r.resolution_type into v_resolution_type
        from public.payment_attempt_review_resolutions r
        where r.payment_attempt_id = new.id;

        if v_resolution_type is null then
          raise exception 'PAYMENT_REVIEW_UNRESOLVED' using errcode = 'P0001';
        end if;

        if old.status = 'processing'
           and new.status = 'completed'
           and v_resolution_type = 'payment_verified' then
          return new;
        end if;

        if old.status = 'processing'
           and new.status = 'canceled'
           and v_resolution_type in ('payment_refunded', 'setup_discarded') then
          return new;
        end if;

        raise exception 'PAYMENT_REVIEW_RESOLUTION_STATUS_MISMATCH' using errcode = 'P0001';
      end if;

      return new;
    end;
    $fn$;
  else
    select pg_get_functiondef('public.guard_payment_attempt()'::regprocedure) into v_actual;
    if position('PAYMENT_REVIEW_REQUIRED' in v_actual) = 0
       or position('CHECKOUT_ATTEMPT_ACTIVE' in v_actual) = 0
       or position('CHECKOUT_RESERVATION_IMMUTABLE' in v_actual) = 0
       or position('PAYMENT_REVIEW_IMMUTABLE' in v_actual) = 0
       or position('PAYMENT_REVIEW_UNRESOLVED' in v_actual) = 0
       or position('payment_attempt_review_resolutions' in v_actual) = 0
       or position('payment_verified' in v_actual) = 0
       or position('pg_advisory_xact_lock' in v_actual) = 0
       or position('hashtextextended' in v_actual) = 0 then
      raise exception
        'function public.guard_payment_attempt() exists with an incompatible definition';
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
  end if;
end
$ensure_guard$;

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

-- ---------------------------------------------------------------------------
-- Restricted atomic resolution operation
-- ---------------------------------------------------------------------------

do $ensure_resolve_fn$
declare
  v_actual text;
begin
  if to_regprocedure(
    'public.resolve_payment_attempt_review(uuid,text,text,uuid,text,text,text,numeric,text)'
  ) is null then
    create function public.resolve_payment_attempt_review(
      p_payment_attempt_id uuid,
      p_resolution_type text,
      p_reason text,
      p_resolved_by_admin_user_id uuid,
      p_stripe_payment_intent_id text default null,
      p_stripe_refund_id text default null,
      p_stripe_setup_intent_id text default null,
      p_verified_amount numeric default null,
      p_verified_currency text default null
    )
    returns uuid
    language plpgsql
    security invoker
    set search_path = ''
    as $fn$
    declare
      v_attempt public.payment_attempts%rowtype;
      v_quote_id uuid;
      v_resolution_id uuid;
      v_next_status text;
    begin
      if p_resolution_type is null
         or p_resolution_type not in ('payment_verified', 'payment_refunded', 'setup_discarded') then
        raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
      end if;
      if p_resolved_by_admin_user_id is null then
        raise exception 'PAYMENT_REVIEW_RESOLUTION_UNAUTHORIZED' using errcode = 'P0001';
      end if;
      if p_reason is null or char_length(btrim(p_reason)) < 1 then
        raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
      end if;

      select * into v_attempt
      from public.payment_attempts
      where id = p_payment_attempt_id
      for update;

      if not found then
        raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
      end if;

      select b.quote_request_id into v_quote_id
      from public.booking_orders b
      where b.id = v_attempt.booking_order_id;

      perform pg_catalog.pg_advisory_xact_lock(
        pg_catalog.hashtextextended('payment_attempts:' || coalesce(v_quote_id, v_attempt.booking_order_id)::text, 0)
      );

      if v_attempt.review_required_at is null or v_attempt.status is distinct from 'processing' then
        raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
      end if;

      if exists (
        select 1 from public.payment_attempt_review_resolutions r
        where r.payment_attempt_id = p_payment_attempt_id
      ) then
        raise exception 'PAYMENT_REVIEW_ALREADY_RESOLVED' using errcode = 'P0001';
      end if;

      if p_resolution_type = 'payment_verified' then
        if v_attempt.mode is distinct from 'payment' then
          raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
        end if;
        if p_stripe_payment_intent_id is null
           or p_stripe_refund_id is not null
           or p_verified_amount is null
           or p_verified_currency is null then
          raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
        end if;
        v_next_status := 'completed';
      elsif p_resolution_type = 'payment_refunded' then
        if v_attempt.mode is distinct from 'payment' then
          raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
        end if;
        -- Full refund of the amount actually received only. Pending or
        -- partial refunds must not call this function.
        if p_stripe_payment_intent_id is null
           or p_stripe_refund_id is null
           or p_verified_amount is null
           or p_verified_currency is null
           or v_attempt.received_amount is null
           or p_verified_amount is distinct from v_attempt.received_amount
           or lower(p_verified_currency) is distinct from lower(coalesce(v_attempt.received_currency, v_attempt.currency)) then
          raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
        end if;
        v_next_status := 'canceled';
      else
        if v_attempt.mode is distinct from 'setup' then
          raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
        end if;
        if p_stripe_refund_id is not null
           or (p_verified_amount is not null and p_verified_amount <> 0)
           or v_attempt.received_amount is not null then
          raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
        end if;
        v_next_status := 'canceled';
      end if;

      insert into public.payment_attempt_review_resolutions (
        payment_attempt_id,
        resolution_type,
        reason,
        resolved_by_admin_user_id,
        stripe_payment_intent_id,
        stripe_refund_id,
        stripe_setup_intent_id,
        verified_amount,
        verified_currency
      ) values (
        p_payment_attempt_id,
        p_resolution_type,
        btrim(p_reason),
        p_resolved_by_admin_user_id,
        p_stripe_payment_intent_id,
        p_stripe_refund_id,
        coalesce(p_stripe_setup_intent_id, v_attempt.stripe_setup_intent_id),
        p_verified_amount,
        case when p_verified_currency is null then null else lower(p_verified_currency) end
      )
      returning id into v_resolution_id;

      update public.payment_attempts
      set status = v_next_status
      where id = p_payment_attempt_id
        and status = 'processing'
        and review_required_at is not null;

      if not found then
        raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID' using errcode = 'P0001';
      end if;

      return v_resolution_id;
    end;
    $fn$;
  else
    select pg_get_functiondef(
      'public.resolve_payment_attempt_review(uuid,text,text,uuid,text,text,text,numeric,text)'::regprocedure
    ) into v_actual;
    if position('PAYMENT_REVIEW_ALREADY_RESOLVED' in v_actual) = 0
       or position('PAYMENT_REVIEW_RESOLUTION_UNAUTHORIZED' in v_actual) = 0
       or position('payment_verified' in v_actual) = 0
       or position('payment_refunded' in v_actual) = 0
       or position('setup_discarded' in v_actual) = 0 then
      raise exception
        'function public.resolve_payment_attempt_review(...) exists with an incompatible definition';
    end if;
  end if;
end
$ensure_resolve_fn$;

revoke all on function public.resolve_payment_attempt_review(
  uuid, text, text, uuid, text, text, text, numeric, text
) from public, anon, authenticated;

grant execute on function public.resolve_payment_attempt_review(
  uuid, text, text, uuid, text, text, text, numeric, text
) to service_role;
