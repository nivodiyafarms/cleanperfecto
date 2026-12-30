-- ============================================================================
-- Migration: payment review evidence, atomic checkout guard and resolution ledger
-- PREPARED FOR REVIEW. Do not apply to any database without separate approval.
--
-- Ordering: immediately after 20261229230000 (PR #40, attribution).
-- Run docs/payment-safety-precheck.sql first. Apply in a single transaction.
--
-- Additive and safely repeatable: existing rows, grants, policies and RLS
-- are preserved. No historical backfill. The only relaxation is that
-- stripe_checkout_session_id may be null while an attempt is reserved.
-- If an object already exists with an incompatible definition, this file
-- fails rather than accepting or overwriting it.
-- ============================================================================

set local lock_timeout = '5s';
-- Fixed for this transaction so deparsed definitions compare identically.
set local search_path = public, pg_catalog;

-- ---------------------------------------------------------------------------
-- Columns on payment_attempts
-- ---------------------------------------------------------------------------

do $add_columns$
declare
  r record;
  v_actual text;
begin
  for r in
    select * from (values
      ('checkout_idempotency_key', 'text'),
      ('checkout_request_params', 'jsonb'),
      ('review_required_at', 'timestamp with time zone'),
      ('review_reason_code', 'text'),
      ('received_amount', 'numeric(12,2)'),
      ('received_subtotal', 'numeric(12,2)'),
      ('received_tax', 'numeric(12,2)'),
      ('received_currency', 'text'),
      ('received_at', 'timestamp with time zone'),
      ('received_stripe_customer_id', 'text'),
      ('review_resolved_at', 'timestamp with time zone')
    ) as t(col, col_type)
  loop
    select format_type(a.atttypid, a.atttypmod)
        || case when a.attnotnull then ' not null' else '' end
        || case when a.attidentity <> '' or a.attgenerated <> '' then ' generated' else '' end
        || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), '')
      into v_actual
    from pg_attribute a
    left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where a.attrelid = 'public.payment_attempts'::regclass
      and a.attname = r.col and a.attnum > 0 and not a.attisdropped;

    if v_actual is null then
      execute format('alter table public.payment_attempts add column %I %s', r.col, r.col_type);
    elsif v_actual <> r.col_type then
      raise exception 'column payment_attempts.% exists with an incompatible definition (expected %, found %)',
        r.col, r.col_type, v_actual;
    end if;
  end loop;

  if exists (
    select 1 from pg_attribute
    where attrelid = 'public.payment_attempts'::regclass
      and attname = 'stripe_checkout_session_id' and attnotnull
  ) then
    alter table public.payment_attempts alter column stripe_checkout_session_id drop not null;
  end if;
end
$add_columns$;

comment on column public.payment_attempts.checkout_idempotency_key is
  'Stripe idempotency key reserved before the Checkout Session is created. Null on attempts created before this migration.';
comment on column public.payment_attempts.checkout_request_params is
  'Exact Stripe Checkout create parameters, including expires_at. Write-once; retries replay them unchanged.';
comment on column public.payment_attempts.review_required_at is
  'Non-null means settlement validation failed. Write-once evidence that is kept after resolution.';
comment on column public.payment_attempts.received_amount is
  'Amount Stripe reports as actually received (PaymentIntent amount_received, else session amount_total). Null for setup mode.';
comment on column public.payment_attempts.review_resolved_at is
  'Set once, only by resolve_payment_attempt_review, equal to the ledger resolved_at. A review is unresolved while review_required_at is set and this is null.';

-- ---------------------------------------------------------------------------
-- Resolution ledger
-- ---------------------------------------------------------------------------

create table if not exists public.payment_attempt_review_resolutions (
  id uuid not null default gen_random_uuid(),
  payment_attempt_id uuid not null,
  resolution_type text not null,
  reason text not null,
  resolved_by_admin_user_id uuid not null,
  resolved_by_role text not null,
  resolved_at timestamptz not null default now(),
  stripe_payment_intent_id text,
  stripe_refund_id text,
  stripe_setup_intent_id text,
  stripe_status text,
  verified_amount numeric(12, 2),
  verified_subtotal numeric(12, 2),
  verified_tax numeric(12, 2),
  verified_currency text
);

do $verify_ledger$
declare
  v_actual text;
  v_expected text := 'id uuid not null default gen_random_uuid(); payment_attempt_id uuid not null; resolution_type text not null; reason text not null; resolved_by_admin_user_id uuid not null; resolved_by_role text not null; resolved_at timestamp with time zone not null default now(); stripe_payment_intent_id text; stripe_refund_id text; stripe_setup_intent_id text; stripe_status text; verified_amount numeric(12,2); verified_subtotal numeric(12,2); verified_tax numeric(12,2); verified_currency text';
begin
  select string_agg(
      a.attname || ' ' || format_type(a.atttypid, a.atttypmod)
        || case when a.attnotnull then ' not null' else '' end
        || coalesce(' default ' || pg_get_expr(d.adbin, d.adrelid), ''),
      '; ' order by a.attnum)
    into v_actual
  from pg_attribute a
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where a.attrelid = 'public.payment_attempt_review_resolutions'::regclass
    and a.attnum > 0 and not a.attisdropped;
  if v_actual is distinct from v_expected then
    raise exception 'table payment_attempt_review_resolutions exists with an incompatible definition (found %)', v_actual;
  end if;
  if exists (select 1 from pg_policy where polrelid = 'public.payment_attempt_review_resolutions'::regclass) then
    raise exception 'table payment_attempt_review_resolutions has unexpected RLS policies';
  end if;
end
$verify_ledger$;

comment on table public.payment_attempt_review_resolutions is
  'Append-only ledger with one terminal resolution per held payment attempt. Written only by resolve_payment_attempt_review. stripe_status, amounts and currency are the values read from Stripe by the server.';
comment on column public.payment_attempt_review_resolutions.verified_amount is
  'payment_verified: PaymentIntent amount_received. payment_refunded: amount of the succeeded full refund. setup_discarded: null.';

-- ---------------------------------------------------------------------------
-- Constraints
-- ---------------------------------------------------------------------------

do $ensure_constraints$
declare
  r record;
  v_actual text;
begin
  for r in select * from (values
    ('payment_attempts', 'payment_attempts_checkout_idempotency_key_key',
$ddl$unique (checkout_idempotency_key)$ddl$,
$def$UNIQUE (checkout_idempotency_key)$def$),
    ('payment_attempts', 'payment_attempts_reservation_check',
$ddl$check (
  (checkout_idempotency_key is null) = (checkout_request_params is null)
  and (checkout_request_params is null or jsonb_typeof(checkout_request_params) = 'object')
  and (stripe_checkout_session_id is not null
    or (checkout_idempotency_key is not null and status in ('created', 'canceled')))
)$ddl$,
$def$CHECK ((((checkout_idempotency_key IS NULL) = (checkout_request_params IS NULL)) AND ((checkout_request_params IS NULL) OR (jsonb_typeof(checkout_request_params) = 'object'::text)) AND ((stripe_checkout_session_id IS NOT NULL) OR ((checkout_idempotency_key IS NOT NULL) AND (status = ANY (ARRAY['created'::text, 'canceled'::text]))))))$def$),
    ('payment_attempts', 'payment_attempts_review_reason_check',
$ddl$check (review_reason_code is null or review_reason_code in (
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
))$ddl$,
$def$CHECK (((review_reason_code IS NULL) OR (review_reason_code = ANY (ARRAY['booking_mismatch'::text, 'customer_mismatch'::text, 'invalid_booking'::text, 'missing_payment_details'::text, 'currency_mismatch'::text, 'authorization_mismatch'::text, 'amount_mismatch'::text, 'unauthorized_adjustment'::text, 'total_mismatch'::text, 'received_amount_mismatch'::text, 'offer_window_mismatch'::text, 'duplicate_settlement'::text]))))$def$),
    ('payment_attempts', 'payment_attempts_review_state_check',
$ddl$check (
  (review_required_at is null) = (review_reason_code is null)
  and (review_resolved_at is null or review_required_at is not null)
  and (review_required_at is null or (
    received_at is not null
    and ((review_resolved_at is null and status = 'processing')
      or (review_resolved_at is not null and status in ('completed', 'canceled')))
  ))
)$ddl$,
$def$CHECK ((((review_required_at IS NULL) = (review_reason_code IS NULL)) AND ((review_resolved_at IS NULL) OR (review_required_at IS NOT NULL)) AND ((review_required_at IS NULL) OR ((received_at IS NOT NULL) AND (((review_resolved_at IS NULL) AND (status = 'processing'::text)) OR ((review_resolved_at IS NOT NULL) AND (status = ANY (ARRAY['completed'::text, 'canceled'::text]))))))))$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_pkey',
$ddl$primary key (id)$ddl$,
$def$PRIMARY KEY (id)$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_attempt_key',
$ddl$unique (payment_attempt_id)$ddl$,
$def$UNIQUE (payment_attempt_id)$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_refund_key',
$ddl$unique (stripe_refund_id)$ddl$,
$def$UNIQUE (stripe_refund_id)$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_attempt_fkey',
$ddl$foreign key (payment_attempt_id) references public.payment_attempts (id) on delete restrict$ddl$,
$def$FOREIGN KEY (payment_attempt_id) REFERENCES payment_attempts(id) ON DELETE RESTRICT$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_admin_fkey',
$ddl$foreign key (resolved_by_admin_user_id) references public.admin_users (id) on delete restrict$ddl$,
$def$FOREIGN KEY (resolved_by_admin_user_id) REFERENCES admin_users(id) ON DELETE RESTRICT$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_reason_check',
$ddl$check (char_length(btrim(reason)) between 1 and 2000)$ddl$,
$def$CHECK (((char_length(btrim(reason)) >= 1) AND (char_length(btrim(reason)) <= 2000)))$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_role_check',
$ddl$check (resolved_by_role in ('owner_admin', 'admin'))$ddl$,
$def$CHECK ((resolved_by_role = ANY (ARRAY['owner_admin'::text, 'admin'::text])))$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_shape_check',
$ddl$check (coalesce(case resolution_type
  when 'payment_verified' then
    stripe_payment_intent_id is not null and stripe_refund_id is null and stripe_setup_intent_id is null
    and stripe_status = 'succeeded' and verified_currency is not null
    and verified_amount > 0 and verified_subtotal > 0 and verified_tax >= 0
    and verified_amount = verified_subtotal + verified_tax
  when 'payment_refunded' then
    stripe_payment_intent_id is not null and stripe_refund_id is not null and stripe_setup_intent_id is null
    and stripe_status = 'succeeded' and verified_currency is not null
    and verified_amount > 0 and verified_subtotal is null and verified_tax is null
  when 'setup_discarded' then
    stripe_payment_intent_id is null and stripe_refund_id is null and stripe_status is null
    and verified_amount is null and verified_subtotal is null and verified_tax is null
    and verified_currency is null
  else false
end, false))$ddl$,
$def$CHECK (COALESCE(
CASE resolution_type
    WHEN 'payment_verified'::text THEN ((stripe_payment_intent_id IS NOT NULL) AND (stripe_refund_id IS NULL) AND (stripe_setup_intent_id IS NULL) AND (stripe_status = 'succeeded'::text) AND (verified_currency IS NOT NULL) AND (verified_amount > (0)::numeric) AND (verified_subtotal > (0)::numeric) AND (verified_tax >= (0)::numeric) AND (verified_amount = (verified_subtotal + verified_tax)))
    WHEN 'payment_refunded'::text THEN ((stripe_payment_intent_id IS NOT NULL) AND (stripe_refund_id IS NOT NULL) AND (stripe_setup_intent_id IS NULL) AND (stripe_status = 'succeeded'::text) AND (verified_currency IS NOT NULL) AND (verified_amount > (0)::numeric) AND (verified_subtotal IS NULL) AND (verified_tax IS NULL))
    WHEN 'setup_discarded'::text THEN ((stripe_payment_intent_id IS NULL) AND (stripe_refund_id IS NULL) AND (stripe_status IS NULL) AND (verified_amount IS NULL) AND (verified_subtotal IS NULL) AND (verified_tax IS NULL) AND (verified_currency IS NULL))
    ELSE false
END, false))$def$)
  ) as t(tbl, name, ddl, expected)
  loop
    select pg_get_constraintdef(c.oid) into v_actual
    from pg_constraint c
    where c.conrelid = ('public.' || r.tbl)::regclass and c.conname = r.name;
    if v_actual is null then
      execute format('alter table public.%I add constraint %I %s', r.tbl, r.name, r.ddl);
    elsif v_actual <> r.expected then
      raise exception 'constraint % exists with an incompatible definition (expected %, found %)', r.name, r.expected, v_actual;
    end if;
  end loop;
end
$ensure_constraints$;

-- ---------------------------------------------------------------------------
-- Indexes. Legacy and reviewed rows sit outside the unique index so that
-- historical data cannot block this migration and received funds can always
-- be recorded. The guard and the resolution function still count them.
-- ---------------------------------------------------------------------------

do $ensure_indexes$
declare
  r record;
  v_actual text;
begin
  for r in select * from (values
    ('payment_attempts_one_live_per_booking_idx',
$ddl$create unique index payment_attempts_one_live_per_booking_idx on public.payment_attempts (booking_order_id) where checkout_idempotency_key is not null and review_required_at is null and status in ('created', 'processing', 'completed')$ddl$,
$def$CREATE UNIQUE INDEX payment_attempts_one_live_per_booking_idx ON public.payment_attempts USING btree (booking_order_id) WHERE ((checkout_idempotency_key IS NOT NULL) AND (review_required_at IS NULL) AND (status = ANY (ARRAY['created'::text, 'processing'::text, 'completed'::text])))$def$),
    ('payment_attempts_review_required_idx',
$ddl$create index payment_attempts_review_required_idx on public.payment_attempts (review_required_at desc) where review_required_at is not null and review_resolved_at is null$ddl$,
$def$CREATE INDEX payment_attempts_review_required_idx ON public.payment_attempts USING btree (review_required_at DESC) WHERE ((review_required_at IS NOT NULL) AND (review_resolved_at IS NULL))$def$),
    ('payment_attempt_review_resolutions_admin_idx',
$ddl$create index payment_attempt_review_resolutions_admin_idx on public.payment_attempt_review_resolutions (resolved_by_admin_user_id)$ddl$,
$def$CREATE INDEX payment_attempt_review_resolutions_admin_idx ON public.payment_attempt_review_resolutions USING btree (resolved_by_admin_user_id)$def$),
    ('payment_attempt_review_resolutions_verified_key',
$ddl$create unique index payment_attempt_review_resolutions_verified_key on public.payment_attempt_review_resolutions (stripe_payment_intent_id) where resolution_type = 'payment_verified'$ddl$,
$def$CREATE UNIQUE INDEX payment_attempt_review_resolutions_verified_key ON public.payment_attempt_review_resolutions USING btree (stripe_payment_intent_id) WHERE (resolution_type = 'payment_verified'::text)$def$)
  ) as t(name, ddl, expected)
  loop
    select i.indexdef || case when x.indisvalid then '' else ' INVALID' end into v_actual
    from pg_indexes i join pg_index x on x.indexrelid = to_regclass('public.' || i.indexname)
    where i.schemaname = 'public' and i.indexname = r.name;
    if v_actual is null then
      execute r.ddl;
    elsif v_actual <> r.expected then
      raise exception 'index % exists with an incompatible definition (expected %, found %)', r.name, r.expected, v_actual;
    end if;
  end loop;
end
$ensure_indexes$;

-- Supabase default privileges grant everything to service_role, so revoke first.
alter table public.payment_attempt_review_resolutions enable row level security;
revoke all privileges on table public.payment_attempt_review_resolutions from public, anon, authenticated, service_role;
grant select on table public.payment_attempt_review_resolutions to service_role;

-- ---------------------------------------------------------------------------
-- Functions: created once, afterwards compared exactly and never replaced.
-- ---------------------------------------------------------------------------

do $ensure_fn$
declare
  v_body text := $fn$
begin
  if tg_table_name = 'payment_attempts' then
    if old.review_required_at is null then
      return old;
    end if;
  end if;
  raise exception 'PAYMENT_REVIEW_EVIDENCE_IMMUTABLE' using errcode = 'P0001';
end;
$fn$;
  v_oid oid := to_regprocedure('public.forbid_payment_review_evidence_change()');
begin
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'forbid_payment_review_evidence_change' and p.oid is distinct from v_oid) then
    raise exception 'function public.forbid_payment_review_evidence_change exists with an incompatible signature';
  end if;
  if v_oid is null then
    execute format($ddl$create function public.forbid_payment_review_evidence_change()
returns trigger language plpgsql security invoker set search_path = '' as %L$ddl$, v_body);
  elsif not exists (
    select 1 from pg_proc p join pg_language l on l.oid = p.prolang
    where p.oid = v_oid
      and replace(p.prosrc, chr(13), '') = replace(v_body, chr(13), '')
      and l.lanname = 'plpgsql'
      and p.prorettype = 'trigger'::regtype and not p.proretset
      and p.prosecdef = false
      and p.provolatile = 'v' and not p.proisstrict
      and p.proconfig = array['search_path=""']
      and coalesce(array_to_string(p.proargnames, ','), '') = ''
  ) then
    raise exception 'function public.forbid_payment_review_evidence_change() exists with an incompatible definition';
  end if;
end
$ensure_fn$;

do $ensure_fn$
declare
  v_body text := $fn$
declare
  v_quote_id uuid;
  v_type text;
begin
  if tg_op = 'INSERT' or (old.review_required_at is null and new.review_required_at is not null) then
    select b.quote_request_id into v_quote_id
    from public.booking_orders b
    where b.id = new.booking_order_id;

    -- Serializes reservations, new reviews and resolutions for the same quote.
    perform pg_catalog.pg_advisory_xact_lock(
      pg_catalog.hashtextextended('payment_attempts:' || coalesce(v_quote_id, new.booking_order_id)::text, 0)
    );
  end if;

  if tg_op = 'INSERT' then
    if new.review_resolved_at is not null then
      raise exception 'PAYMENT_REVIEW_IMMUTABLE' using errcode = 'P0001';
    end if;
    if exists (
      select 1
      from public.payment_attempts p
      join public.booking_orders b on b.id = p.booking_order_id
      where b.quote_request_id = v_quote_id
        and p.review_required_at is not null
        and p.review_resolved_at is null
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

  if old.review_required_at is null then
    if new.review_resolved_at is not null then
      raise exception 'PAYMENT_REVIEW_IMMUTABLE' using errcode = 'P0001';
    end if;
    return new;
  end if;

  if (new.id, new.mode, new.amount, new.currency, new.stripe_customer_id, new.payment_method_type,
      new.package_subtotal_before_ach_incentive, new.ach_savings_amount, new.created_at,
      new.review_required_at, new.review_reason_code, new.received_amount, new.received_subtotal,
      new.received_tax, new.received_currency, new.received_at, new.received_stripe_customer_id,
      new.stripe_payment_intent_id, new.stripe_setup_intent_id, new.stripe_checkout_session_id,
      new.booking_order_id)
     is distinct from
     (old.id, old.mode, old.amount, old.currency, old.stripe_customer_id, old.payment_method_type,
      old.package_subtotal_before_ach_incentive, old.ach_savings_amount, old.created_at,
      old.review_required_at, old.review_reason_code, old.received_amount, old.received_subtotal,
      old.received_tax, old.received_currency, old.received_at, old.received_stripe_customer_id,
      old.stripe_payment_intent_id, old.stripe_setup_intent_id, old.stripe_checkout_session_id,
      old.booking_order_id) then
    raise exception 'PAYMENT_REVIEW_IMMUTABLE' using errcode = 'P0001';
  end if;

  if (new.status, new.review_resolved_at) is distinct from (old.status, old.review_resolved_at) then
    if old.review_resolved_at is not null then
      raise exception 'PAYMENT_REVIEW_ALREADY_RESOLVED' using errcode = 'P0001';
    end if;
    select r.resolution_type into v_type
    from public.payment_attempt_review_resolutions r
    where r.payment_attempt_id = old.id and r.resolved_at = new.review_resolved_at;
    if v_type is null then
      raise exception 'PAYMENT_REVIEW_UNRESOLVED' using errcode = 'P0001';
    end if;
    if new.status is distinct from (case when v_type = 'payment_verified' then 'completed' else 'canceled' end) then
      raise exception 'PAYMENT_REVIEW_RESOLUTION_STATUS_MISMATCH' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$fn$;
  v_oid oid := to_regprocedure('public.guard_payment_attempt()');
begin
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'guard_payment_attempt' and p.oid is distinct from v_oid) then
    raise exception 'function public.guard_payment_attempt exists with an incompatible signature';
  end if;
  if v_oid is null then
    execute format($ddl$create function public.guard_payment_attempt()
returns trigger language plpgsql security invoker set search_path = '' as %L$ddl$, v_body);
  elsif not exists (
    select 1 from pg_proc p join pg_language l on l.oid = p.prolang
    where p.oid = v_oid
      and replace(p.prosrc, chr(13), '') = replace(v_body, chr(13), '')
      and l.lanname = 'plpgsql'
      and p.prorettype = 'trigger'::regtype and not p.proretset
      and p.prosecdef = false
      and p.provolatile = 'v' and not p.proisstrict
      and p.proconfig = array['search_path=""']
      and coalesce(array_to_string(p.proargnames, ','), '') = ''
  ) then
    raise exception 'function public.guard_payment_attempt() exists with an incompatible definition';
  end if;
end
$ensure_fn$;

do $ensure_fn$
declare
  v_body text := $fn$
declare
  v_role text;
  v_booking_id uuid;
  v_quote_id uuid;
  v_a public.payment_attempts%rowtype;
  v_b public.booking_orders%rowtype;
  v_customer text;
  v_currency text := pg_catalog.lower(p_verified_currency);
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_id uuid;
  v_event text;
begin
  select u.role into v_role
  from public.admin_users u
  where u.id = p_resolved_by_admin_user_id and u.active and u.role in ('owner_admin', 'admin')
  for share;
  if v_role is null then
    raise exception 'PAYMENT_REVIEW_RESOLUTION_UNAUTHORIZED' using errcode = 'P0001';
  end if;

  if p_resolution_type is null or p_resolution_type not in ('payment_verified', 'payment_refunded', 'setup_discarded')
     or p_reason is null or pg_catalog.char_length(pg_catalog.btrim(p_reason)) not between 1 and 2000 then
    raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: type or reason' using errcode = 'P0001';
  end if;

  select p.booking_order_id, b.quote_request_id into v_booking_id, v_quote_id
  from public.payment_attempts p join public.booking_orders b on b.id = p.booking_order_id
  where p.id = p_payment_attempt_id;
  if v_booking_id is null then
    raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: unknown attempt' using errcode = 'P0001';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('payment_attempts:' || coalesce(v_quote_id, v_booking_id)::text, 0)
  );

  select * into v_a from public.payment_attempts p where p.id = p_payment_attempt_id for update;
  if v_a.review_resolved_at is not null then
    raise exception 'PAYMENT_REVIEW_ALREADY_RESOLVED' using errcode = 'P0001';
  end if;
  if v_a.review_required_at is null or v_a.status <> 'processing' then
    raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: attempt is not under review' using errcode = 'P0001';
  end if;

  if p_resolution_type = 'setup_discarded' then
    if v_a.mode <> 'setup'
       or v_a.stripe_payment_intent_id is not null
       or v_a.received_amount is not null or v_a.received_subtotal is not null
       or v_a.received_tax is not null or v_a.received_currency is not null
       or p_stripe_payment_intent_id is not null or p_stripe_refund_id is not null
       or p_stripe_status is not null or p_verified_amount is not null
       or p_verified_subtotal is not null or p_verified_tax is not null or p_verified_currency is not null
       or (v_a.stripe_setup_intent_id is not null and p_stripe_setup_intent_id is distinct from v_a.stripe_setup_intent_id) then
      raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: not a setup without funds' using errcode = 'P0001';
    end if;
  else
    if v_a.mode <> 'payment'
       or coalesce(p_stripe_payment_intent_id, '') = ''
       or (v_a.stripe_payment_intent_id is not null and p_stripe_payment_intent_id <> v_a.stripe_payment_intent_id)
       or p_stripe_setup_intent_id is not null
       or p_stripe_status is distinct from 'succeeded'
       or p_verified_amount is null or p_verified_amount <= 0 or p_verified_amount <> pg_catalog.round(p_verified_amount, 2)
       or coalesce(v_currency, '') = ''
       or (v_a.received_amount is not null and p_verified_amount <> v_a.received_amount)
       or (v_a.received_currency is not null and v_currency <> pg_catalog.lower(v_a.received_currency)) then
      raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: Stripe evidence does not match the full received payment' using errcode = 'P0001';
    end if;
  end if;

  if p_resolution_type = 'payment_refunded' then
    if coalesce(p_stripe_refund_id, '') = '' or p_verified_subtotal is not null or p_verified_tax is not null then
      raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: refund reference' using errcode = 'P0001';
    end if;
  elsif p_resolution_type = 'payment_verified' then
    select * into v_b from public.booking_orders b where b.id = v_booking_id for update;
    select c.stripe_customer_id into v_customer from public.customers c where c.id = v_b.customer_id;

    if v_b.booking_type <> 'prepaid_package' or v_b.status <> 'awaiting_payment'
       or v_b.prepaid_package_total is null or v_b.effective_price_per_visit is null
       or v_b.frequency not in ('weekly', 'biweekly', 'every_4_weeks')
       or exists (select 1 from public.prepaid_packages k where k.booking_order_id = v_booking_id) then
      raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: booking cannot be fulfilled' using errcode = 'P0001';
    end if;

    if exists (
      select 1 from public.payment_attempts o
      where o.id <> v_a.id
        and ((o.booking_order_id = v_booking_id and o.status in ('created', 'processing', 'completed'))
          or (o.stripe_payment_intent_id = p_stripe_payment_intent_id and o.status = 'completed'))
    ) then
      raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: another live or paid attempt exists' using errcode = 'P0001';
    end if;

    if v_a.stripe_customer_id is null or v_customer is distinct from v_a.stripe_customer_id
       or (v_a.received_stripe_customer_id is not null and v_a.received_stripe_customer_id <> v_a.stripe_customer_id)
       or v_currency <> pg_catalog.lower(v_a.currency)
       or p_stripe_refund_id is not null
       or v_a.amount is null
       or p_verified_subtotal is distinct from v_a.amount
       or p_verified_tax is null or p_verified_tax < 0 or p_verified_tax <> pg_catalog.round(p_verified_tax, 2)
       or p_verified_amount <> p_verified_subtotal + p_verified_tax
       or (v_a.received_subtotal is not null and v_a.received_subtotal <> p_verified_subtotal)
       or (v_a.received_tax is not null and v_a.received_tax <> p_verified_tax)
       or (case when v_a.payment_method_type = 'us_bank_account'
            then v_a.package_subtotal_before_ach_incentive is distinct from v_b.prepaid_package_total
              or v_a.ach_savings_amount is distinct from v_b.prepaid_package_total - v_a.amount
            else v_a.amount <> v_b.prepaid_package_total
              or coalesce(v_a.ach_savings_amount, 0) <> 0
              or coalesce(v_a.package_subtotal_before_ach_incentive, 0) <> 0 end) then
      raise exception 'PAYMENT_REVIEW_RESOLUTION_INVALID: unresolved discrepancy' using errcode = 'P0001';
    end if;
  end if;

  insert into public.payment_attempt_review_resolutions (
    payment_attempt_id, resolution_type, reason, resolved_by_admin_user_id, resolved_by_role, resolved_at,
    stripe_payment_intent_id, stripe_refund_id, stripe_setup_intent_id, stripe_status,
    verified_amount, verified_subtotal, verified_tax, verified_currency
  ) values (
    v_a.id, p_resolution_type, pg_catalog.btrim(p_reason), p_resolved_by_admin_user_id, v_role, v_now,
    p_stripe_payment_intent_id, p_stripe_refund_id, p_stripe_setup_intent_id, p_stripe_status,
    p_verified_amount, p_verified_subtotal, p_verified_tax, v_currency
  ) returning id into v_id;

  update public.payment_attempts
  set status = case when p_resolution_type = 'payment_verified' then 'completed' else 'canceled' end,
      review_resolved_at = v_now
  where id = v_a.id;

  if p_resolution_type = 'payment_verified' then
    -- Durable fulfillment job, committed with the resolution. 'failed' is the
    -- state the webhook retry sweep claims immediately.
    v_event := 'payment_review_resolution:' || v_id::text;
    insert into public.stripe_webhook_events (stripe_event_id, event_type, processing_status, failure_reason, payload)
    values (v_event, 'cleanperfecto.payment_review.fulfill', 'failed', 'queued payment review fulfillment',
      pg_catalog.jsonb_build_object(
        'id', v_event,
        'type', 'cleanperfecto.payment_review.fulfill',
        'data', pg_catalog.jsonb_build_object('object', pg_catalog.jsonb_build_object('id', v_a.stripe_checkout_session_id))
      ));
  end if;

  return v_id;
end;
$fn$;
  v_oid oid := to_regprocedure('public.resolve_payment_attempt_review(uuid,text,text,uuid,text,text,text,text,numeric,numeric,numeric,text)');
begin
  if exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'resolve_payment_attempt_review' and p.oid is distinct from v_oid) then
    raise exception 'function public.resolve_payment_attempt_review exists with an incompatible signature';
  end if;
  if v_oid is null then
    execute format($ddl$create function public.resolve_payment_attempt_review(p_payment_attempt_id uuid,
  p_resolution_type text,
  p_reason text,
  p_resolved_by_admin_user_id uuid,
  p_stripe_payment_intent_id text,
  p_stripe_refund_id text,
  p_stripe_setup_intent_id text,
  p_stripe_status text,
  p_verified_amount numeric,
  p_verified_subtotal numeric,
  p_verified_tax numeric,
  p_verified_currency text)
returns uuid language plpgsql security definer set search_path = '' as %L$ddl$, v_body);
  elsif not exists (
    select 1 from pg_proc p join pg_language l on l.oid = p.prolang
    where p.oid = v_oid
      and replace(p.prosrc, chr(13), '') = replace(v_body, chr(13), '')
      and l.lanname = 'plpgsql'
      and p.prorettype = 'uuid'::regtype and not p.proretset
      and p.prosecdef = true
      and p.provolatile = 'v' and not p.proisstrict
      and p.proconfig = array['search_path=""']
      and coalesce(array_to_string(p.proargnames, ','), '') = 'p_payment_attempt_id,p_resolution_type,p_reason,p_resolved_by_admin_user_id,p_stripe_payment_intent_id,p_stripe_refund_id,p_stripe_setup_intent_id,p_stripe_status,p_verified_amount,p_verified_subtotal,p_verified_tax,p_verified_currency'
  ) then
    raise exception 'function public.resolve_payment_attempt_review(uuid,text,text,uuid,text,text,text,text,numeric,numeric,numeric,text) exists with an incompatible definition';
  end if;
end
$ensure_fn$;

revoke all on function public.guard_payment_attempt() from public, anon, authenticated;
revoke all on function public.forbid_payment_review_evidence_change() from public, anon, authenticated;
revoke all on function public.resolve_payment_attempt_review(uuid,text,text,uuid,text,text,text,text,numeric,numeric,numeric,text) from public, anon, authenticated;
grant execute on function public.resolve_payment_attempt_review(uuid,text,text,uuid,text,text,text,text,numeric,numeric,numeric,text) to service_role;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

do $ensure_triggers$
declare
  r record;
  v_actual text;
begin
  for r in select * from (values
    ('payment_attempts', 'payment_attempts_guard',
$ddl$create trigger payment_attempts_guard before insert or update on public.payment_attempts for each row execute function public.guard_payment_attempt()$ddl$,
$def$CREATE TRIGGER payment_attempts_guard BEFORE INSERT OR UPDATE ON public.payment_attempts FOR EACH ROW EXECUTE FUNCTION guard_payment_attempt()$def$),
    ('payment_attempts', 'payment_attempts_keep_review_evidence',
$ddl$create trigger payment_attempts_keep_review_evidence before delete on public.payment_attempts for each row execute function public.forbid_payment_review_evidence_change()$ddl$,
$def$CREATE TRIGGER payment_attempts_keep_review_evidence BEFORE DELETE ON public.payment_attempts FOR EACH ROW EXECUTE FUNCTION forbid_payment_review_evidence_change()$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_immutable',
$ddl$create trigger payment_attempt_review_resolutions_immutable before delete or update on public.payment_attempt_review_resolutions for each row execute function public.forbid_payment_review_evidence_change()$ddl$,
$def$CREATE TRIGGER payment_attempt_review_resolutions_immutable BEFORE DELETE OR UPDATE ON public.payment_attempt_review_resolutions FOR EACH ROW EXECUTE FUNCTION forbid_payment_review_evidence_change()$def$),
    ('payment_attempt_review_resolutions', 'payment_attempt_review_resolutions_no_truncate',
$ddl$create trigger payment_attempt_review_resolutions_no_truncate before truncate on public.payment_attempt_review_resolutions for each statement execute function public.forbid_payment_review_evidence_change()$ddl$,
$def$CREATE TRIGGER payment_attempt_review_resolutions_no_truncate BEFORE TRUNCATE ON public.payment_attempt_review_resolutions FOR EACH STATEMENT EXECUTE FUNCTION forbid_payment_review_evidence_change()$def$)
  ) as t(tbl, name, ddl, expected)
  loop
    select pg_get_triggerdef(g.oid) || case when g.tgenabled = 'O' then '' else ' (not enabled)' end into v_actual
    from pg_trigger g
    where g.tgrelid = ('public.' || r.tbl)::regclass and g.tgname = r.name and not g.tgisinternal;
    if v_actual is null then
      execute r.ddl;
    elsif v_actual <> r.expected then
      raise exception 'trigger % exists with an incompatible definition (expected %, found %)', r.name, r.expected, v_actual;
    end if;
  end loop;
end
$ensure_triggers$;
