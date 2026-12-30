-- ============================================================================
-- Migration: CP-24 Owner-only Record Outside Payment
--
-- AUTHORED ONLY — DO NOT APPLY to Production (numabqpfnigejtdwpxng) or
-- Preview (pitvmtsenkcuapixrilg). Owner applies after review.
--
-- Timestamp deliberately ordered AFTER the open, unmerged sibling PRs'
-- authored migrations (20261229230000 attribution, 20261230000000
-- checkout safety) so merge order stays stable once those land. This
-- file does not depend on either PR's schema.
--
-- Adds the minimal nullable metadata needed to record an already-received
-- Zelle/Cash payment outside Stripe, plus one narrow atomic RPC that:
--   - verifies the actor is an active owner-equivalent admin_users row
--   - acquires the shared visit_payment_claim advisory lock
--   - creates confirmed pricing from a frozen booking_orders total only
--     when eligible and missing
--   - completes the visit when authorized (no customer notification side
--     effects — those live in application code and are deliberately
--     skipped by this path)
--   - suppresses review requests and cancels unsent visit-specific
--     payment/completion/reminder notifications
--   - records the payment as paid with manual tax provenance
--   - writes an immutable financial_audit_log row
-- Any failure rolls the entire transaction back.
--
-- Re-runnable: additive columns use IF NOT EXISTS; constraint/function
-- replacements are idempotent DROP IF EXISTS + CREATE. Incompatible-schema
-- checks refuse to proceed when a required predecessor object is missing.
-- ============================================================================

-- Transaction-scoped lock timeout before any DDL so a stuck peer fails
-- closed instead of hanging the migration indefinitely. Supabase applies
-- each migration inside a transaction, so SET LOCAL is effective here.
SET LOCAL lock_timeout = '5s';

do $$
begin
  if to_regclass('public.service_visit_payments') is null then
    raise exception 'CP-24 migration refuses: public.service_visit_payments is missing';
  end if;
  if to_regclass('public.service_visit_pricing') is null then
    raise exception 'CP-24 migration refuses: public.service_visit_pricing is missing';
  end if;
  if to_regclass('public.service_visits') is null then
    raise exception 'CP-24 migration refuses: public.service_visits is missing';
  end if;
  if to_regclass('public.financial_audit_log') is null then
    raise exception 'CP-24 migration refuses: public.financial_audit_log is missing';
  end if;
  if to_regclass('public.admin_users') is null then
    raise exception 'CP-24 migration refuses: public.admin_users is missing';
  end if;
  if to_regclass('public.booking_orders') is null then
    raise exception 'CP-24 migration refuses: public.booking_orders is missing';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Nullable metadata on the existing payment ledger (reuse, never a new
-- money table). All columns nullable so every pre-existing row stays valid.
-- ---------------------------------------------------------------------------
alter table public.service_visit_payments
  add column if not exists payment_received_on date;

alter table public.service_visit_payments
  add column if not exists tax_source text;

alter table public.service_visit_payments
  add column if not exists tax_manual_reason text;

alter table public.service_visit_payments
  add column if not exists recorded_by_admin_user_id uuid references public.admin_users (id);

alter table public.service_visit_payments
  add column if not exists outside_payment_private_note text;

-- Drop/re-add the tax_source check so re-runs stay compatible even if an
-- earlier draft used a different allowed set.
alter table public.service_visit_payments
  drop constraint if exists service_visit_payments_tax_source_check;

alter table public.service_visit_payments
  add constraint service_visit_payments_tax_source_check
  check (tax_source is null or tax_source in ('stripe_tax', 'manual'));

comment on column public.service_visit_payments.payment_received_on is
  'Calendar date (America/Chicago) the owner already received the outside payment. Distinct from paid_at (system recording timestamp). Null for every non-outside settlement path.';

comment on column public.service_visit_payments.tax_source is
  'stripe_tax: amount came from a Stripe Tax Calculation. manual: owner-entered tax for an outside settlement (CP-24). Null on legacy rows created before this column existed.';

comment on column public.service_visit_payments.tax_manual_reason is
  'Required when tax_source=manual AND the entered tax differs from any previously saved Stripe Tax calculation on the row. Null otherwise.';

comment on column public.service_visit_payments.recorded_by_admin_user_id is
  'Owner admin who recorded an outside payment. Null for Stripe-card and the pre-existing Cash/Zelle (record_external_*) path, which attribute via financial_audit_log only.';

comment on column public.service_visit_payments.outside_payment_private_note is
  'Owner-only private note attached to an outside settlement. Never surfaced to customers, invoices, or receipts.';

-- ---------------------------------------------------------------------------
-- Audit action_type widening (additive).
-- ---------------------------------------------------------------------------
alter table public.financial_audit_log
  drop constraint if exists financial_audit_log_action_type_check;

alter table public.financial_audit_log
  add constraint financial_audit_log_action_type_check
  check (action_type in (
    'external_payment_recorded',
    'fee_waived',
    'refund_issued',
    'financial_correction',
    'tax_override',
    'role_changed',
    'payment_configuration_changed',
    'tax_reversal_reconciled',
    'fee_collected',
    'invoice_voided',
    'custom_charge_added',
    'custom_charge_removed',
    'custom_discount_added',
    'custom_discount_removed',
    'final_total_revision_started',
    'outside_payment_recorded'
  ));

-- ---------------------------------------------------------------------------
-- Atomic owner-only outside-payment RPC.
-- SECURITY DEFINER (plan): body still verifies owner via admin_users; EXECUTE
-- is revoked from public/anon/authenticated and granted only to service_role.
-- ---------------------------------------------------------------------------
drop function if exists public.record_outside_visit_payment_with_audit(
  uuid, uuid, text, numeric, numeric, numeric, numeric, date, text, text, text, boolean, text
);

create function public.record_outside_visit_payment_with_audit(
  p_service_visit_id uuid,
  p_actor_admin_user_id uuid,
  p_payment_method_type text,
  p_service_amount numeric,
  p_tax_amount numeric,
  p_tip_amount numeric,
  p_total_received numeric,
  p_payment_received_on date,
  p_external_payment_reference text,
  p_private_note text,
  p_tax_manual_reason text,
  p_confirm_completed boolean,
  p_idempotency_key text
)
returns public.service_visit_payments
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_actor_role text;
  v_actor_active boolean;
  v_visit public.service_visits%rowtype;
  v_pricing public.service_visit_pricing%rowtype;
  v_payment public.service_visit_payments%rowtype;
  v_booking_total numeric(10, 2);
  v_booking_type text;
  v_booking_frequency text;
  v_booking_snapshot jsonb;
  v_booking_status text;
  v_expected_total numeric(10, 2);
  v_previous_state jsonb;
  v_created_pricing boolean := false;
  v_completed_visit boolean := false;
  v_today_chicago date;
  v_existing_tax numeric(10, 2);
begin
  -- Transaction-local lock timeout so a stuck contender fails closed rather
  -- than holding a serverless request open indefinitely.
  perform set_config('lock_timeout', '3000', true);

  if p_payment_method_type not in ('zelle', 'cash') then
    raise exception 'outside_payment_invalid_method';
  end if;
  if p_service_amount is null or p_service_amount < 0
     or p_tax_amount is null or p_tax_amount < 0
     or p_tip_amount is null or p_tip_amount < 0
     or p_total_received is null or p_total_received < 0 then
    raise exception 'outside_payment_invalid_amount';
  end if;
  if round(p_service_amount + p_tax_amount + p_tip_amount, 2) is distinct from round(p_total_received, 2) then
    raise exception 'outside_payment_total_mismatch';
  end if;
  v_expected_total := round(p_total_received, 2);

  if p_payment_received_on is null then
    raise exception 'outside_payment_date_required';
  end if;
  v_today_chicago := (timezone('America/Chicago', now()))::date;
  if p_payment_received_on > v_today_chicago then
    raise exception 'outside_payment_future_date';
  end if;

  if p_idempotency_key is null or length(trim(p_idempotency_key)) = 0 then
    raise exception 'outside_payment_idempotency_required';
  end if;

  -- Owner verification from durable admin_users — never trust a client-supplied
  -- role string. Must match server authorization: active owner-equivalent only.
  select role, active into v_actor_role, v_actor_active
  from public.admin_users
  where id = p_actor_admin_user_id;

  if v_actor_role is null then
    raise exception 'outside_payment_actor_not_found';
  end if;
  if v_actor_active is not true then
    raise exception 'outside_payment_actor_inactive';
  end if;
  if v_actor_role not in ('owner_admin', 'admin') then
    raise exception 'outside_payment_owner_required';
  end if;

  -- Shared settlement lock with claim_visit_payment_attempt /
  -- record_external_visit_payment_with_audit / begin_visit_payment_retry.
  -- Online collection that already claimed this lock / tip_confirmed_at
  -- will refuse outside settlement below; outside settlement that wins
  -- sets tip_confirmed_at so claim_visit_payment_attempt returns not_eligible.
  perform pg_advisory_xact_lock(hashtextextended('visit_payment_claim:' || p_service_visit_id::text, 0));

  select * into v_visit
  from public.service_visits
  where id = p_service_visit_id
  for update;

  if v_visit.id is null then
    raise exception 'outside_payment_visit_not_found';
  end if;

  if v_visit.status = 'cancelled' then
    raise exception 'outside_payment_visit_cancelled';
  end if;
  if v_visit.status = 'requested' then
    raise exception 'outside_payment_visit_unconfirmed';
  end if;
  if v_visit.status not in ('scheduled', 'work_finished', 'completed') then
    raise exception 'outside_payment_visit_ineligible_status';
  end if;

  -- Prepaid / recurring are out of V1 scope.
  if v_visit.prepaid_package_id is not null then
    raise exception 'outside_payment_prepaid_blocked';
  end if;
  if v_visit.recurring_schedule_id is not null then
    raise exception 'outside_payment_recurring_blocked';
  end if;
  if v_visit.frequency is not null and v_visit.frequency <> 'one_time' then
    raise exception 'outside_payment_recurring_blocked';
  end if;

  if v_visit.booking_order_id is null then
    raise exception 'outside_payment_booking_required';
  end if;

  select calculated_total, booking_type, frequency, pricing_snapshot, status
    into v_booking_total, v_booking_type, v_booking_frequency, v_booking_snapshot, v_booking_status
  from public.booking_orders
  where id = v_visit.booking_order_id
  for share;

  if v_booking_status = 'cancelled' then
    raise exception 'outside_payment_booking_cancelled';
  end if;
  if v_booking_total is null then
    raise exception 'outside_payment_booking_price_missing';
  end if;
  if v_booking_type in ('prepaid_package', 'recurring')
     or (v_booking_frequency is not null and v_booking_frequency <> 'one_time') then
    raise exception 'outside_payment_booking_type_blocked';
  end if;

  select * into v_pricing
  from public.service_visit_pricing
  where service_visit_id = p_service_visit_id
  for update;

  -- Pricing must be resolved BEFORE completing the visit: the post-completion
  -- freeze trigger blocks estimated -> confirmed once status is completed.
  if v_pricing.id is not null then
    if v_pricing.price_status = 'pending_customer_approval' then
      raise exception 'outside_payment_pending_customer_approval';
    end if;
    if v_pricing.price_status = 'revision_in_progress' then
      raise exception 'outside_payment_revision_in_progress';
    end if;
    if v_pricing.requires_customer_approval is true then
      raise exception 'outside_payment_pending_customer_approval';
    end if;
    if coalesce(v_pricing.custom_discount_amount, 0) <> 0
       or coalesce(v_pricing.custom_charge_amount, 0) <> 0 then
      -- Ambiguous / unresolved adjustments — refuse rather than auto-classify.
      raise exception 'outside_payment_ambiguous_adjustments';
    end if;
    if v_pricing.price_status = 'confirmed' then
      if round(v_pricing.amount_due_from_customer, 2) is distinct from round(p_service_amount, 2) then
        raise exception 'outside_payment_service_amount_mismatch';
      end if;
    elsif v_pricing.price_status = 'estimated' then
      if v_visit.status = 'completed' then
        -- Cannot promote estimated pricing after completion (freeze trigger).
        raise exception 'outside_payment_pricing_ineligible';
      end if;
      -- Promote the existing estimate only when it already matches the
      -- frozen booking total the owner is recording against.
      if round(v_pricing.amount_due_from_customer, 2) is distinct from round(v_booking_total, 2)
         or round(p_service_amount, 2) is distinct from round(v_booking_total, 2) then
        raise exception 'outside_payment_service_amount_mismatch';
      end if;
      update public.service_visit_pricing
      set price_status = 'confirmed',
          previously_approved_amount = amount_due_from_customer,
          confirmed_at = now(),
          confirmed_by = 'admin:' || p_actor_admin_user_id::text,
          payment_status = case
            when amount_due_from_customer > 0 then 'awaiting_payment'
            else payment_status
          end
      where id = v_pricing.id
      returning * into v_pricing;
    else
      raise exception 'outside_payment_pricing_ineligible';
    end if;
  else
    -- Create confirmed pricing from the frozen booking only (INSERT is
    -- allowed even after completion — the freeze trigger is UPDATE-only).
    if round(p_service_amount, 2) is distinct from round(v_booking_total, 2) then
      raise exception 'outside_payment_service_amount_mismatch';
    end if;
    insert into public.service_visit_pricing (
      service_visit_id,
      pricing_version,
      pricing_snapshot,
      base_amount,
      add_on_ids,
      add_on_amount,
      total_amount,
      amount_due_from_customer,
      price_status,
      payment_status,
      previously_approved_amount,
      requires_customer_approval,
      confirmed_at,
      confirmed_by,
      revision_number
    ) values (
      p_service_visit_id,
      'outside_payment_v1',
      coalesce(v_booking_snapshot, '{}'::jsonb),
      v_booking_total,
      '{}',
      0,
      v_booking_total,
      v_booking_total,
      'confirmed',
      'awaiting_payment',
      v_booking_total,
      false,
      now(),
      'admin:' || p_actor_admin_user_id::text,
      0
    )
    returning * into v_pricing;
    v_created_pricing := true;
  end if;

  select * into v_payment
  from public.service_visit_payments
  where service_visit_id = p_service_visit_id
  for update;

  -- Refuse applied / unresolved referral credits — never silently remove or
  -- recalculate them. Check payment amount and any reserved/consumed redemption.
  if v_payment.id is not null and coalesce(v_payment.referral_credit_amount, 0) <> 0 then
    raise exception 'outside_payment_referral_credit_present';
  end if;
  if to_regclass('public.referral_redemptions') is not null then
    if exists (
      select 1
      from public.referral_redemptions
      where service_visit_id = p_service_visit_id
        and status in ('reserved', 'consumed')
    ) then
      raise exception 'outside_payment_referral_credit_present';
    end if;
  end if;

  if v_payment.id is not null then
    -- Idempotent replay: same outside settlement already recorded.
    if v_payment.status = 'paid'
       and v_payment.tax_source = 'manual'
       and v_payment.payment_method_type = p_payment_method_type
       and round(coalesce(v_payment.total_amount, -1), 2) = v_expected_total
       and round(coalesce(v_payment.approved_amount, -1), 2) = round(p_service_amount, 2)
       and round(coalesce(v_payment.tax_amount, -1), 2) = round(p_tax_amount, 2)
       and round(coalesce(v_payment.tip_amount, -1), 2) = round(p_tip_amount, 2)
       and v_payment.payment_received_on is not distinct from p_payment_received_on
    then
      return v_payment;
    end if;

    if v_payment.status in ('paid', 'partially_refunded', 'refunded', 'no_payment_due') then
      raise exception 'outside_payment_already_settled';
    end if;
    if v_payment.status in ('processing', 'requires_action') then
      raise exception 'outside_payment_stripe_in_flight';
    end if;
    if v_payment.stripe_payment_intent_id is not null and v_payment.status <> 'payment_failed' then
      raise exception 'outside_payment_stripe_in_flight';
    end if;
    -- payment_failed is refused (not silently overwritten) — matches form/server eligibility.
    if v_payment.status = 'payment_failed' then
      raise exception 'outside_payment_payment_ineligible';
    end if;
    if v_payment.status <> 'created' then
      raise exception 'outside_payment_payment_ineligible';
    end if;
    -- Tip already confirmed on a created row (e.g. abandoned Stripe freeze) —
    -- refuse with a specific reason rather than a misleading concurrent_conflict.
    if v_payment.tip_confirmed_at is not null then
      raise exception 'outside_payment_tip_confirmed';
    end if;

    v_existing_tax := v_payment.tax_amount;
    if v_existing_tax is not null
       and round(v_existing_tax, 2) is distinct from round(p_tax_amount, 2)
       and (p_tax_manual_reason is null or length(trim(p_tax_manual_reason)) = 0) then
      raise exception 'outside_payment_tax_reason_required';
    end if;

    v_previous_state := jsonb_build_object(
      'visitStatus', v_visit.status,
      'priceStatus', v_pricing.price_status,
      'paymentStatus', v_payment.status,
      'approvedAmount', v_payment.approved_amount,
      'taxAmount', v_payment.tax_amount,
      'tipAmount', v_payment.tip_amount,
      'totalAmount', v_payment.total_amount,
      'taxSource', v_payment.tax_source
    );

    -- Settle in place while tip_confirmed_at is still null (freeze trigger).
    update public.service_visit_payments
    set approved_amount = round(p_service_amount, 2),
        tip_basis_amount = round(p_service_amount, 2),
        tip_selection_type = 'custom',
        tip_percentage = null,
        tip_amount = round(p_tip_amount, 2),
        tax_amount = round(p_tax_amount, 2),
        total_amount = v_expected_total,
        tip_selected_at = coalesce(tip_selected_at, now()),
        tip_confirmed_at = now(),
        payment_method_type = p_payment_method_type,
        external_payment_reference = p_external_payment_reference,
        status = 'paid',
        paid_at = now(),
        payment_received_on = p_payment_received_on,
        tax_source = 'manual',
        tax_manual_reason = nullif(trim(p_tax_manual_reason), ''),
        recorded_by_admin_user_id = p_actor_admin_user_id,
        outside_payment_private_note = nullif(trim(p_private_note), ''),
        tax_transaction_status = 'not_applicable',
        stripe_tax_calculation_id = null,
        stripe_tax_transaction_id = null
    where id = v_payment.id
      and status = 'created'
      and tip_confirmed_at is null
    returning * into v_payment;

    if v_payment.id is null then
      raise exception 'outside_payment_concurrent_conflict';
    end if;
  else
    v_previous_state := jsonb_build_object(
      'visitStatus', v_visit.status,
      'priceStatus', v_pricing.price_status,
      'paymentStatus', null,
      'createdPricing', v_created_pricing
    );

    insert into public.service_visit_payments (
      service_visit_id,
      service_visit_pricing_id,
      approved_amount,
      tip_basis_amount,
      tip_selection_type,
      tip_percentage,
      tip_amount,
      tax_amount,
      total_amount,
      tip_selected_at,
      tip_confirmed_at,
      payment_method_type,
      external_payment_reference,
      status,
      paid_at,
      payment_received_on,
      tax_source,
      tax_manual_reason,
      recorded_by_admin_user_id,
      outside_payment_private_note,
      tax_transaction_status,
      idempotency_key
    ) values (
      p_service_visit_id,
      v_pricing.id,
      round(p_service_amount, 2),
      round(p_service_amount, 2),
      'custom',
      null,
      round(p_tip_amount, 2),
      round(p_tax_amount, 2),
      v_expected_total,
      now(),
      now(),
      p_payment_method_type,
      p_external_payment_reference,
      'paid',
      now(),
      p_payment_received_on,
      'manual',
      nullif(trim(p_tax_manual_reason), ''),
      p_actor_admin_user_id,
      nullif(trim(p_private_note), ''),
      'not_applicable',
      p_idempotency_key
    )
    returning * into v_payment;
  end if;

  -- Complete the visit inside this same transaction when requested and still open.
  if v_visit.status in ('scheduled', 'work_finished') then
    if p_confirm_completed is not true then
      raise exception 'outside_payment_completion_confirmation_required';
    end if;
    update public.service_visits
    set status = 'completed',
        completed_at = coalesce(completed_at, now()),
        work_finished_at = coalesce(work_finished_at, now()),
        review_request_suppressed = true
    where id = p_service_visit_id
      and status in ('scheduled', 'work_finished');
    v_completed_visit := true;
  else
    -- Already completed: still suppress future review requests.
    update public.service_visits
    set review_request_suppressed = true
    where id = p_service_visit_id;
  end if;

  update public.service_visit_pricing
  set payment_status = 'paid'
  where service_visit_id = p_service_visit_id;

  -- Cancel unsent visit-specific appointment / reminder / completion /
  -- review / payment notifications so the dispatcher never sends them after
  -- settlement. Consent/legal communications (consent_required,
  -- consent_reminder) and cancelled notices are intentionally preserved.
  update public.service_visit_notifications
  set state = 'cancelled'
  where service_visit_id = p_service_visit_id
    and state in ('pending', 'sending')
    and notification_type in (
      'reminder_24h',
      'appointment_confirmed',
      'rescheduled',
      'completed',
      'final_total_ready',
      'review_request',
      'payment_succeeded',
      'payment_failed',
      'payment_action_required',
      'pricing_approval_required'
    );

  insert into public.financial_audit_log (
    actor_admin_user_id, actor_role, action_type,
    target_entity_type, target_entity_id, service_visit_id,
    reason, metadata
  ) values (
    p_actor_admin_user_id, v_actor_role, 'outside_payment_recorded',
    'service_visit_payment', v_payment.id, p_service_visit_id,
    coalesce(nullif(trim(p_external_payment_reference), ''), 'outside_payment'),
    jsonb_build_object(
      'paymentMethodType', p_payment_method_type,
      'serviceAmount', round(p_service_amount, 2),
      'taxAmount', round(p_tax_amount, 2),
      'tipAmount', round(p_tip_amount, 2),
      'totalReceived', v_expected_total,
      'paymentReceivedOn', p_payment_received_on,
      'taxSource', 'manual',
      'taxManualReason', nullif(trim(p_tax_manual_reason), ''),
      'privateNote', nullif(trim(p_private_note), ''),
      'previousState', v_previous_state,
      'resultingState', jsonb_build_object(
        'visitStatus', 'completed',
        'paymentStatus', 'paid',
        'completedVisit', v_completed_visit,
        'createdPricing', v_created_pricing,
        'reviewRequestSuppressed', true,
        'taxTransactionStatus', 'not_applicable'
      ),
      'idempotencyKey', p_idempotency_key
    )
  );

  return v_payment;
end;
$$;

comment on function public.record_outside_visit_payment_with_audit(
  uuid, uuid, text, numeric, numeric, numeric, numeric, date, text, text, text, boolean, text
) is
  'CP-24: atomically records an owner-only outside (Zelle/Cash) payment with manual tax, optionally completing the visit and suppressing customer notifications. service_role EXECUTE only. See src/lib/payments/record-outside-payment.ts.';

do $$
begin
  execute 'revoke all on function public.record_outside_visit_payment_with_audit(uuid, uuid, text, numeric, numeric, numeric, numeric, date, text, text, text, boolean, text) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.record_outside_visit_payment_with_audit(uuid, uuid, text, numeric, numeric, numeric, numeric, date, text, text, text, boolean, text) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.record_outside_visit_payment_with_audit(uuid, uuid, text, numeric, numeric, numeric, numeric, date, text, text, text, boolean, text) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.record_outside_visit_payment_with_audit(uuid, uuid, text, numeric, numeric, numeric, numeric, date, text, text, text, boolean, text) to service_role';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- CP-24 completion race fix: replace complete_service_visit so it shares the
-- visit_payment_claim advisory lock with outside settlement / online claim,
-- returns whether THIS call transitioned the visit, advances pricing only
-- from awaiting_completion -> awaiting_payment (never downgrades paid), and
-- no-ops when an outside settlement already won.
--
-- Signature change void -> boolean is additive for callers that ignore the
-- result; TypeScript now consumes the boolean for side-effect gating.
-- ---------------------------------------------------------------------------
drop function if exists public.complete_service_visit(uuid);

create function public.complete_service_visit(p_service_visit_id uuid)
returns boolean
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_updated_count integer;
  v_prepaid_package_id uuid;
  v_visit_number smallint;
  v_payment_status text;
  v_tax_source text;
  v_pricing_payment_status text;
begin
  -- Same transaction lock as record_outside_visit_payment_with_audit /
  -- claim_visit_payment_attempt. Released automatically at commit/rollback.
  perform pg_advisory_xact_lock(
    hashtextextended('visit_payment_claim:' || p_service_visit_id::text, 0)
  );

  select p.status, p.tax_source
    into v_payment_status, v_tax_source
  from public.service_visit_payments p
  where p.service_visit_id = p_service_visit_id
  for update;

  select pr.payment_status
    into v_pricing_payment_status
  from public.service_visit_pricing pr
  where pr.service_visit_id = p_service_visit_id
  for update;

  -- Already externally settled: idempotent no-op — do not re-complete,
  -- do not touch pricing, do not consume package credit.
  if (v_payment_status = 'paid' and v_tax_source = 'manual')
     or (v_pricing_payment_status = 'paid' and v_tax_source = 'manual') then
    return false;
  end if;

  update public.service_visits
  set status = 'completed',
      completed_at = now()
  where id = p_service_visit_id
    and status in ('scheduled', 'work_finished');

  get diagnostics v_updated_count = row_count;
  if v_updated_count = 0 then
    return false;
  end if;

  -- Only advance unpaid completion-gated pricing. Never downgrade settled,
  -- refunded, processing, or no_payment_due states.
  update public.service_visit_pricing
  set payment_status = 'awaiting_payment'
  where service_visit_id = p_service_visit_id
    and payment_status = 'awaiting_completion';

  select prepaid_package_id, visit_number
    into v_prepaid_package_id, v_visit_number
  from public.service_visits
  where id = p_service_visit_id;

  if v_prepaid_package_id is not null then
    insert into public.package_visit_usages (prepaid_package_id, service_visit_id, visit_number)
    values (v_prepaid_package_id, p_service_visit_id, v_visit_number)
    on conflict (service_visit_id) do nothing;

    if found then
      update public.prepaid_packages
      set remaining_visit_count = remaining_visit_count - 1
      where id = v_prepaid_package_id
        and remaining_visit_count > 0;
    end if;
  end if;

  return true;
end;
$$;

comment on function public.complete_service_visit(uuid) is
  'CP-24-hardened idempotent completion under visit_payment_claim. Returns true only when THIS call transitioned scheduled/work_finished -> completed. No-ops (false) when already completed/cancelled/requested or when an outside (manual-tax) settlement already paid the visit. Advances pricing only awaiting_completion -> awaiting_payment. At most one package_visit_usages row / remaining_visit_count decrement per visit.';

do $$
begin
  execute 'revoke all on function public.complete_service_visit(uuid) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.complete_service_visit(uuid) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.complete_service_visit(uuid) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.complete_service_visit(uuid) to service_role';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Prevent new suppressible notifications from being inserted after an outside
-- settlement has already paid the visit. Consent/legal types are not blocked.
--
-- CRITICAL (round 3): take visit_payment_claim BEFORE reading payment state.
-- Without the lock, an INSERT that starts while an outside-settlement
-- transaction is still open cannot see the uncommitted paid row, inserts
-- 'pending'/'sending', and survives after the settlement's cancel step —
-- leaving a queued customer notification on older dispatchers that share
-- the Preview DB. With the lock, the insert waits for settlement to commit
-- or roll back, then either suppresses (committed) or proceeds (rolled back).
-- Lock order is always visit_payment_claim first, then row reads — same as
-- record_outside_visit_payment_with_audit / complete_service_visit /
-- claim_visit_payment_attempt / claim_payment_link_resend below.
-- ---------------------------------------------------------------------------
create or replace function public.suppress_visit_notification_after_outside_settlement()
returns trigger
language plpgsql
volatile
set search_path = public, pg_temp
as $$
declare
  v_outside_settled boolean := false;
begin
  if NEW.service_visit_id is null then
    return NEW;
  end if;

  if NEW.notification_type not in (
    'reminder_24h',
    'appointment_confirmed',
    'rescheduled',
    'completed',
    'final_total_ready',
    'review_request',
    'payment_succeeded',
    'payment_failed',
    'payment_action_required',
    'pricing_approval_required'
  ) then
    return NEW;
  end if;

  -- Same transaction-level advisory lock as settlement / completion / online
  -- claim. Released automatically at COMMIT/ROLLBACK of THIS insert's txn.
  perform pg_advisory_xact_lock(
    hashtextextended('visit_payment_claim:' || NEW.service_visit_id::text, 0)
  );

  -- Separate statement after the lock so READ COMMITTED takes a fresh
  -- snapshot that includes a just-committed outside settlement (or sees
  -- nothing if that settlement rolled back).
  select exists (
    select 1
    from public.service_visit_payments p
    where p.service_visit_id = NEW.service_visit_id
      and p.status = 'paid'
      and p.tax_source = 'manual'
  ) into v_outside_settled;

  if v_outside_settled then
    return null;
  end if;

  return NEW;
end;
$$;

comment on function public.suppress_visit_notification_after_outside_settlement() is
  'CP-24: VOLATILE BEFORE INSERT guard. For suppressible visit notification types, acquires visit_payment_claim then re-reads payment state under READ COMMITTED. Skips the insert when an outside (manual-tax) settlement has committed; allows the insert when settlement rolled back or never occurred. Consent/legal types never take the lock or get suppressed. Lock order: advisory lock first, then payment read — matches settlement/completion/claim paths to avoid deadlocks.';

drop trigger if exists service_visit_notifications_suppress_after_outside_settlement
  on public.service_visit_notifications;

create trigger service_visit_notifications_suppress_after_outside_settlement
before insert on public.service_visit_notifications
for each row
execute function public.suppress_visit_notification_after_outside_settlement();

-- ---------------------------------------------------------------------------
-- Harden claim_payment_link_resend: share visit_payment_claim (lock order),
-- recheck settlement under the lock, and refuse a suppressed/missing insert
-- with a controlled exception instead of returning a null row that older
-- callers would dereference.
-- ---------------------------------------------------------------------------
create or replace function public.claim_payment_link_resend(
  p_service_visit_id uuid,
  p_customer_id uuid,
  p_idempotency_key text,
  p_now timestamptz,
  p_cooldown_seconds integer,
  p_rate_limit_window_seconds integer,
  p_rate_limit_max integer
)
returns public.service_visit_notifications
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_most_recent timestamptz;
  v_recent_count integer;
  v_row public.service_visit_notifications;
  v_outside_settled boolean := false;
  v_pricing_paid boolean := false;
begin
  -- Shared settlement lock FIRST (before any row reads/writes) — same key
  -- and order as outside settlement, completion, online claim, and the
  -- notification suppress trigger. Replaces the prior md5-based lock so
  -- concurrent settlement and resend cannot deadlock on two different keys.
  perform pg_advisory_xact_lock(
    hashtextextended('visit_payment_claim:' || p_service_visit_id::text, 0)
  );

  -- Fresh settlement recheck under the lock.
  select exists (
    select 1
    from public.service_visit_payments p
    where p.service_visit_id = p_service_visit_id
      and p.status = 'paid'
      and p.tax_source = 'manual'
  ) into v_outside_settled;

  select exists (
    select 1
    from public.service_visit_pricing pr
    where pr.service_visit_id = p_service_visit_id
      and pr.payment_status = 'paid'
  ) into v_pricing_paid;

  if v_outside_settled or v_pricing_paid then
    raise exception 'outside_payment_settled';
  end if;

  select max(scheduled_send_at) into v_most_recent
  from public.service_visit_notifications
  where service_visit_id = p_service_visit_id
    and notification_type = 'final_total_ready'
    and idempotency_key like '%:resend:%';

  if v_most_recent is not null and p_now - v_most_recent < make_interval(secs => p_cooldown_seconds) then
    raise exception 'duplicate_request';
  end if;

  select count(*) into v_recent_count
  from public.service_visit_notifications
  where service_visit_id = p_service_visit_id
    and notification_type = 'final_total_ready'
    and idempotency_key like '%:resend:%'
    and scheduled_send_at > p_now - make_interval(secs => p_rate_limit_window_seconds);

  if v_recent_count >= p_rate_limit_max then
    raise exception 'rate_limited';
  end if;

  insert into public.service_visit_notifications (
    service_visit_id, customer_id, notification_type, channel, scheduled_send_at, idempotency_key, state, claimed_at
  ) values (
    p_service_visit_id, p_customer_id, 'final_total_ready', 'email', p_now, p_idempotency_key, 'sending', p_now
  )
  returning * into v_row;

  -- Trigger may drop the row (return NULL) if settlement committed between
  -- the recheck above and the INSERT's own lock wait — treat as settled,
  -- never return a null row for callers to dereference.
  if v_row.id is null then
    raise exception 'outside_payment_settled';
  end if;

  return v_row;
end;
$$;

comment on function public.claim_payment_link_resend(uuid, uuid, text, timestamptz, integer, integer, integer) is
  'CP-24-hardened atomic resend claim. Acquires visit_payment_claim first (shared with outside settlement / completion / notification suppress), refuses when the visit is already paid/outside-settled (raises outside_payment_settled), enforces duplicate/rate-limit on prior :resend: attempts, and inserts the ledger row already in ''sending''. A suppressed INSERT (trigger drop) also raises outside_payment_settled — never returns NULL. Raises duplicate_request/rate_limited unchanged. Sole caller: requestFreshPaymentLink.';

do $$
begin
  execute 'revoke all on function public.claim_payment_link_resend(uuid, uuid, text, timestamptz, integer, integer, integer) from public';
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function public.claim_payment_link_resend(uuid, uuid, text, timestamptz, integer, integer, integer) from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on function public.claim_payment_link_resend(uuid, uuid, text, timestamptz, integer, integer, integer) from authenticated';
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.claim_payment_link_resend(uuid, uuid, text, timestamptz, integer, integer, integer) to service_role';
  end if;
end $$;
