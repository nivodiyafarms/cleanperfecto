#!/usr/bin/env bash
# CP-24 Postgres 17 acceptance harness with genuine concurrent connections.
# Usage: scripts/cp24-pg17-outside-payment-test.sh [database_name]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_NAME="${1:-cp24_outside_payment_test}"
PGUSER="${PGUSER:-postgres}"
export PGUSER

echo "==> Recreating database ${DB_NAME}"
sudo -u postgres dropdb --if-exists "${DB_NAME}"
sudo -u postgres createdb "${DB_NAME}"

echo "==> Applying sequential harness (real freeze triggers + migration twice)"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${ROOT}/scripts/cp24-pg17-outside-payment-test.sql"

TMPDIR="$(mktemp -d /tmp/cp24-pg17.XXXXXX)"
chmod 755 "${TMPDIR}"
trap 'rm -rf "${TMPDIR}"' EXIT

echo "==> Concurrent double outside submit (two connections)"
cat > "${TMPDIR}/outside_a.sql" <<'SQL'
BEGIN;
select public.record_outside_visit_payment_with_audit(
  'f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  'ZL-A', null, null, true, 'outside-payment:f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4:v1'
);
select pg_sleep(1.5);
COMMIT;
SQL

cat > "${TMPDIR}/outside_b.sql" <<'SQL'
BEGIN;
select public.record_outside_visit_payment_with_audit(
  'f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  'ZL-B', null, null, true, 'outside-payment:f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4:v1'
);
COMMIT;
SQL

chmod a+r "${TMPDIR}/outside_a.sql" "${TMPDIR}/outside_b.sql"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/outside_a.sql" >"${TMPDIR}/outside_a.out" 2>&1 &
PID_A=$!
sleep 0.2
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/outside_b.sql" >"${TMPDIR}/outside_b.out" 2>&1 &
PID_B=$!
set +e
wait "${PID_A}"; EXIT_A=$?
wait "${PID_B}"; EXIT_B=$?
set -e
if [[ "${EXIT_A}" -ne 0 || "${EXIT_B}" -ne 0 ]]; then
  echo "ERROR: concurrent outside submit failed (A=${EXIT_A} B=${EXIT_B})" >&2
  cat "${TMPDIR}/outside_a.out" >&2 || true
  cat "${TMPDIR}/outside_b.out" >&2 || true
  exit 1
fi

sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
do \$\$
declare
  c_pay int;
  c_audit int;
begin
  select count(*) into c_pay from service_visit_payments
    where service_visit_id = 'f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4' and status = 'paid';
  select count(*) into c_audit from financial_audit_log
    where service_visit_id = 'f4f4f4f4-f4f4-f4f4-f4f4-f4f4f4f4f4f4'
      and action_type = 'outside_payment_recorded';
  if c_pay <> 1 or c_audit <> 1 then
    raise exception 'concurrent outside submit expected 1 payment + 1 audit, got payments=% audit=%', c_pay, c_audit;
  end if;
end \$\$;
"

echo "==> Concurrent outside settlement vs online claim (two connections)"
cat > "${TMPDIR}/race_outside.sql" <<'SQL'
BEGIN;
select public.record_outside_visit_payment_with_audit(
  '66666666-6666-6666-6666-666666666666',
  '11111111-1111-1111-1111-111111111111',
  'cash', 435, 37, 20, 492, '2026-09-01',
  null, null, null, true, 'outside-payment:66666666-6666-6666-6666-666666666666:v1'
);
select pg_sleep(1.5);
COMMIT;
SQL

cat > "${TMPDIR}/race_online.sql" <<'SQL'
BEGIN;
do $$
begin
  begin
    perform public.claim_visit_payment_attempt(
      '66666666-6666-6666-6666-666666666666', 'cus_race', 'pm_race', 'visa', '4242'
    );
  exception when others then
    if sqlerrm not like '%not_eligible%' then
      raise;
    end if;
  end;
end $$;
COMMIT;
SQL

chmod a+r "${TMPDIR}/race_outside.sql" "${TMPDIR}/race_online.sql"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/race_outside.sql" >"${TMPDIR}/race_outside.out" 2>&1 &
PID_OUT=$!
sleep 0.2
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/race_online.sql" >"${TMPDIR}/race_online.out" 2>&1 &
PID_ON=$!
set +e
wait "${PID_OUT}"; EXIT_OUT=$?
wait "${PID_ON}"; EXIT_ON=$?
set -e
# One side may legally fail (not_eligible) depending on who wins — outputs are checked via DB state.

sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
do \$\$
declare
  v_pay public.service_visit_payments%rowtype;
  c_pay int;
  c_audit int;
  v_reminder text;
begin
  select count(*) into c_pay from service_visit_payments
    where service_visit_id = '66666666-6666-6666-6666-666666666666';
  select * into v_pay from service_visit_payments
    where service_visit_id = '66666666-6666-6666-6666-666666666666';
  select count(*) into c_audit from financial_audit_log
    where service_visit_id = '66666666-6666-6666-6666-666666666666'
      and action_type = 'outside_payment_recorded';
  select state into v_reminder from service_visit_notifications
    where idempotency_key = 'race-reminder';

  -- Exactly one settlement path must win. Outside winner: paid+manual, 1 audit,
  -- reminder cancelled, and a subsequent claim is not_eligible.
  if v_pay.tax_source = 'manual' and v_pay.status = 'paid' then
    if c_pay <> 1 or c_audit <> 1 then
      raise exception 'outside-won race invariants failed payments=% audit=%', c_pay, c_audit;
    end if;
    if v_reminder <> 'cancelled' then
      raise exception 'reminder_24h should be cancelled after outside settlement, got %', v_reminder;
    end if;
    begin
      perform public.claim_visit_payment_attempt(
        '66666666-6666-6666-6666-666666666666', 'cus_x', 'pm_x', 'visa', '0000'
      );
      raise exception 'post-outside claim should be not_eligible';
    exception when others then
      if sqlerrm not like '%not_eligible%' then raise; end if;
    end;
  elsif v_pay.status = 'processing' and v_pay.payment_method_type = 'stripe_card' then
    -- Online won: outside must not have written a paid manual row / audit.
    if c_audit <> 0 then
      raise exception 'online-won race still wrote outside audit';
    end if;
    if v_pay.tax_source is not distinct from 'manual' then
      raise exception 'online-won race unexpectedly has tax_source=manual';
    end if;
  else
    raise exception 'unexpected race outcome status=% tax_source=% method=%', v_pay.status, v_pay.tax_source, v_pay.payment_method_type;
  end if;
end \$\$;
"

echo "==> Concurrent completion vs outside settlement (two connections)"
# Reproduce the reviewer race: outside settles while completion holds/contends
# the same visit_payment_claim lock. Exactly one durable settlement path wins;
# pricing must never regress to awaiting_payment after a paid outside settle.
cat > "${TMPDIR}/complete_first.sql" <<'SQL'
BEGIN;
select public.complete_service_visit('c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2') as changed;
select pg_sleep(1.5);
COMMIT;
SQL

cat > "${TMPDIR}/outside_vs_complete.sql" <<'SQL'
BEGIN;
select public.record_outside_visit_payment_with_audit(
  'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2:v1'
);
COMMIT;
SQL

chmod a+r "${TMPDIR}/complete_first.sql" "${TMPDIR}/outside_vs_complete.sql"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/complete_first.sql" >"${TMPDIR}/complete_first.out" 2>&1 &
PID_COMP=$!
sleep 0.2
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/outside_vs_complete.sql" >"${TMPDIR}/outside_vs_complete.out" 2>&1 &
PID_OUTC=$!
set +e
wait "${PID_COMP}"; EXIT_COMP=$?
wait "${PID_OUTC}"; EXIT_OUTC=$?
set -e
if [[ "${EXIT_COMP}" -ne 0 ]]; then
  echo "ERROR: completion race failed (complete=${EXIT_COMP})" >&2
  cat "${TMPDIR}/complete_first.out" >&2 || true
  cat "${TMPDIR}/outside_vs_complete.out" >&2 || true
  exit 1
fi
# Outside may succeed (completion won first, then outside settles) or the
# completion may have been the only transition — either way payment/pricing
# must end consistent.

sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
do \$\$
declare
  v_visit public.service_visits%rowtype;
  v_pricing public.service_visit_pricing%rowtype;
  v_pay public.service_visit_payments%rowtype;
  v_pending int;
  v_audit int;
begin
  select * into v_visit from service_visits where id = 'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2';
  select * into v_pricing from service_visit_pricing where service_visit_id = 'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2';
  select * into v_pay from service_visit_payments where service_visit_id = 'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2';
  select count(*) into v_audit from financial_audit_log
    where service_visit_id = 'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2'
      and action_type = 'outside_payment_recorded';
  select count(*) into v_pending from service_visit_notifications
    where service_visit_id = 'c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2'
      and state = 'pending'
      and notification_type in ('reminder_24h','appointment_confirmed','completed','review_request');

  if v_visit.status <> 'completed' then
    raise exception 'completion race: visit must be completed, got %', v_visit.status;
  end if;

  if v_pay.id is not null and v_pay.status = 'paid' and v_pay.tax_source = 'manual' then
    -- Outside won (or completed first then outside settled): pricing paid, no pending suppressibles, 1 audit.
    if v_pricing.payment_status <> 'paid' then
      raise exception 'completion race outside-won: pricing must be paid, got %', v_pricing.payment_status;
    end if;
    if v_audit <> 1 then
      raise exception 'completion race outside-won: expected 1 audit, got %', v_audit;
    end if;
    if v_pending <> 0 then
      raise exception 'completion race outside-won: suppressible notifications still pending=%', v_pending;
    end if;
    -- Prove insert suppress still holds after the race.
    insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
    values ('c2c2c2c2-c2c2-c2c2-c2c2-c2c2c2c2c2c2', '33333333-3333-3333-3333-333333333333', 'completed', 'pending', 'c2-post-race-completed');
    if exists (select 1 from service_visit_notifications where idempotency_key = 'c2-post-race-completed') then
      raise exception 'completion race: post-settlement completed insert must be suppressed';
    end if;
  elsif v_pay.id is null and v_pricing.payment_status = 'awaiting_payment' and v_audit = 0 then
    -- Completion alone won (outside refused / rolled back) — awaiting_payment is correct.
    null;
  else
    raise exception 'completion race unexpected outcome visit=% pricing=% pay_status=% tax=% audit=%',
      v_visit.status, v_pricing.payment_status, v_pay.status, v_pay.tax_source, v_audit;
  end if;
end \$\$;
"

echo "==> R3: notification insert during open outside settlement (commit) ×10"
# Reviewer race: Session A begins outside settlement (cancel + paid insert) and
# sleeps before COMMIT. Session B inserts 'completed'. With the advisory lock
# in the trigger, B waits; after A commits, B's insert is suppressed.
for i in $(seq 1 10); do
  VISIT_ID=$(sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -Atqc \
    "insert into public.service_visits(customer_id, booking_order_id, frequency, status, work_finished_at) values ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished', now()) returning id;" \
    | tr -d '[:space:]')
  KEY="r3-commit-${i}-$(date +%s%N)"
  if [[ ! "${VISIT_ID}" =~ ^[0-9a-f-]{36}$ ]]; then
    echo "ERROR: bad VISIT_ID capture: '${VISIT_ID}'" >&2
    exit 1
  fi

  cat > "${TMPDIR}/r3a.sql" <<SQL
BEGIN;
select public.record_outside_visit_payment_with_audit(
  '${VISIT_ID}'::uuid,
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:${VISIT_ID}:v1'
);
select pg_sleep(1.2);
COMMIT;
SQL

  cat > "${TMPDIR}/r3b.sql" <<SQL
BEGIN;
insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values ('${VISIT_ID}'::uuid, '33333333-3333-3333-3333-333333333333', 'completed', 'pending', '${KEY}');
COMMIT;
SQL

  chmod a+r "${TMPDIR}/r3a.sql" "${TMPDIR}/r3b.sql"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3a.sql" >"${TMPDIR}/r3a.out" 2>&1 &
  PID_R3A=$!
  sleep 0.35
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3b.sql" >"${TMPDIR}/r3b.out" 2>&1 &
  PID_R3B=$!
  set +e
  wait "${PID_R3A}"; EXIT_R3A=$?
  wait "${PID_R3B}"; EXIT_R3B=$?
  set -e
  if [[ "${EXIT_R3A}" -ne 0 ]]; then
    echo "ERROR: R3 commit iter ${i}: outside settlement failed" >&2
    cat "${TMPDIR}/r3a.out" >&2
    exit 1
  fi
  if [[ "${EXIT_R3B}" -ne 0 ]]; then
    echo "ERROR: R3 commit iter ${i}: notification insert failed unexpectedly" >&2
    cat "${TMPDIR}/r3b.out" >&2
    exit 1
  fi
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
  do \$\$
  declare c int;
  begin
    select count(*) into c from service_visit_notifications where idempotency_key = '${KEY}';
    if c <> 0 then
      raise exception 'R3 commit iter ${i}: completed notification leaked after settlement';
    end if;
    select count(*) into c from service_visit_notifications
      where service_visit_id = '${VISIT_ID}'::uuid
        and state in ('pending','sending')
        and notification_type in (
          'reminder_24h','appointment_confirmed','rescheduled','completed',
          'final_total_ready','review_request','payment_succeeded','payment_failed',
          'payment_action_required','pricing_approval_required'
        );
    if c <> 0 then
      raise exception 'R3 commit iter ${i}: suppressible pending/sending remained after settlement';
    end if;
  end \$\$;
  "
done
echo "R3 commit suppress ×10 passed"

echo "==> R3: notification insert during open outside settlement (rollback)"
cat > "${TMPDIR}/r3roll_a.sql" <<'SQL'
BEGIN;
select public.record_outside_visit_payment_with_audit(
  'a3000002-0000-4000-8000-000000000002',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:a3000002-0000-4000-8000-000000000002:v1'
);
select pg_sleep(1.2);
ROLLBACK;
SQL

cat > "${TMPDIR}/r3roll_b.sql" <<'SQL'
BEGIN;
insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values ('a3000002-0000-4000-8000-000000000002', '33333333-3333-3333-3333-333333333333', 'completed', 'pending', 'r3-rollback-completed');
COMMIT;
SQL

chmod a+r "${TMPDIR}/r3roll_a.sql" "${TMPDIR}/r3roll_b.sql"
sudo -u postgres psql -d "${DB_NAME}" -f "${TMPDIR}/r3roll_a.sql" >"${TMPDIR}/r3roll_a.out" 2>&1 &
PID_ROLLA=$!
sleep 0.35
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3roll_b.sql" >"${TMPDIR}/r3roll_b.out" 2>&1 &
PID_ROLLB=$!
set +e
wait "${PID_ROLLA}" || true
wait "${PID_ROLLB}"; EXIT_ROLLB=$?
set -e
if [[ "${EXIT_ROLLB}" -ne 0 ]]; then
  echo "ERROR: R3 rollback: insert should succeed after settlement rollback" >&2
  cat "${TMPDIR}/r3roll_b.out" >&2
  exit 1
fi
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
do \$\$
declare c int; v_status text;
begin
  select count(*) into c from service_visit_notifications where idempotency_key = 'r3-rollback-completed' and state = 'pending';
  if c <> 1 then raise exception 'R3 rollback: expected pending completed insert after rollback, got %', c; end if;
  select status into v_status from service_visits where id = 'a3000002-0000-4000-8000-000000000002';
  if v_status <> 'work_finished' then raise exception 'R3 rollback: visit should remain work_finished, got %', v_status; end if;
  select count(*) into c from service_visit_payments where service_visit_id = 'a3000002-0000-4000-8000-000000000002';
  if c <> 0 then raise exception 'R3 rollback: payment should not exist'; end if;
end \$\$;
"

echo "==> R3c: claim_payment_link_resend during open outside settlement ×10"
for i in $(seq 1 10); do
  VISIT_ID=$(sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -Atqc \
    "with v as (insert into public.service_visits(customer_id, booking_order_id, frequency, status, work_finished_at, completed_at) values ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'completed', now(), now()) returning id), p as (insert into public.service_visit_pricing (service_visit_id, pricing_version, base_amount, total_amount, amount_due_from_customer, price_status, payment_status, previously_approved_amount, confirmed_at, confirmed_by) select id, 'v1', 435, 435, 435, 'confirmed', 'awaiting_payment', 435, now(), 'admin:1' from v returning service_visit_id) select service_visit_id::text from p;" \
    | tr -d '[:space:]')
  RESEND_KEY="r3-resend-${i}-$(date +%s%N)"
  if [[ ! "${VISIT_ID}" =~ ^[0-9a-f-]{36}$ ]]; then
    echo "ERROR: bad R3c VISIT_ID capture: '${VISIT_ID}'" >&2
    exit 1
  fi

  cat > "${TMPDIR}/r3c_out.sql" <<SQL
BEGIN;
select public.record_outside_visit_payment_with_audit(
  '${VISIT_ID}'::uuid,
  '11111111-1111-1111-1111-111111111111',
  'cash', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:${VISIT_ID}:v1'
);
select pg_sleep(1.2);
COMMIT;
SQL

  cat > "${TMPDIR}/r3c_resend.sql" <<SQL
BEGIN;
do \$\$
begin
  begin
    perform public.claim_payment_link_resend(
      '${VISIT_ID}'::uuid,
      '33333333-3333-3333-3333-333333333333',
      '${RESEND_KEY}',
      now(), 30, 3600, 3
    );
    -- Resend won the lock first: row may exist briefly; outside cancel
    -- (verified after both sessions) must leave no pending/sending.
  exception when others then
    if sqlerrm not like '%outside_payment_settled%' then
      raise;
    end if;
  end;
end \$\$;
COMMIT;
SQL

  chmod a+r "${TMPDIR}/r3c_out.sql" "${TMPDIR}/r3c_resend.sql"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3c_out.sql" >"${TMPDIR}/r3c_out.out" 2>&1 &
  PID_R3CO=$!
  sleep 0.35
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3c_resend.sql" >"${TMPDIR}/r3c_resend.out" 2>&1 &
  PID_R3CR=$!
  set +e
  wait "${PID_R3CO}"; EXIT_R3CO=$?
  wait "${PID_R3CR}"; EXIT_R3CR=$?
  set -e
  if [[ "${EXIT_R3CO}" -ne 0 || "${EXIT_R3CR}" -ne 0 ]]; then
    echo "ERROR: R3c iter ${i} failed (out=${EXIT_R3CO} resend=${EXIT_R3CR})" >&2
    cat "${TMPDIR}/r3c_out.out" >&2 || true
    cat "${TMPDIR}/r3c_resend.out" >&2 || true
    exit 1
  fi
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
  do \$\$
  declare c int;
  begin
    select count(*) into c from service_visit_notifications
      where service_visit_id = '${VISIT_ID}'::uuid
        and notification_type = 'final_total_ready'
        and state in ('pending','sending');
    if c <> 0 then
      raise exception 'R3c iter ${i}: payment-link resend left pending/sending row';
    end if;
  end \$\$;
  "
done
echo "R3c resend suppress ×10 passed"

echo "==> R3: notification commits first, outside cancels it"
VISIT_FIRST=$(sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -Atqc \
  "insert into public.service_visits(customer_id, booking_order_id, frequency, status, work_finished_at) values ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished', now()) returning id;" \
  | tr -d '[:space:]')
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values ('${VISIT_FIRST}'::uuid, '33333333-3333-3333-3333-333333333333', 'completed', 'pending', 'r3-first-completed'),
       ('${VISIT_FIRST}'::uuid, '33333333-3333-3333-3333-333333333333', 'review_request', 'sending', 'r3-first-review');
select public.record_outside_visit_payment_with_audit(
  '${VISIT_FIRST}'::uuid,
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:${VISIT_FIRST}:v1'
);
do \$\$
declare c int;
begin
  select count(*) into c from service_visit_notifications
    where service_visit_id = '${VISIT_FIRST}'::uuid
      and idempotency_key in ('r3-first-completed','r3-first-review')
      and state = 'cancelled';
  if c <> 2 then raise exception 'R3 first-insert: expected both cancelled, got %', c; end if;
end \$\$;
"

echo "==> R3: unrelated visit insert not blocked by open settlement on another visit"
cat > "${TMPDIR}/r3unrel_a.sql" <<'SQL'
BEGIN;
select public.record_outside_visit_payment_with_audit(
  'a3000001-0000-4000-8000-000000000001',
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:a3000001-0000-4000-8000-000000000001:v1'
);
select pg_sleep(2);
COMMIT;
SQL

cat > "${TMPDIR}/r3unrel_b.sql" <<'SQL'
BEGIN;
insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values ('a3000004-0000-4000-8000-000000000004', '33333333-3333-3333-3333-333333333333', 'appointment_confirmed', 'pending', 'r3-unrelated-confirmed');
COMMIT;
SQL

chmod a+r "${TMPDIR}/r3unrel_a.sql" "${TMPDIR}/r3unrel_b.sql"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3unrel_a.sql" >"${TMPDIR}/r3unrel_a.out" 2>&1 &
PID_UA=$!
sleep 0.3
# Unrelated insert must finish quickly (not wait for the 2s sleep).
START_MS=$(date +%s%3N)
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3unrel_b.sql" >"${TMPDIR}/r3unrel_b.out" 2>&1
END_MS=$(date +%s%3N)
ELAPSED=$((END_MS - START_MS))
wait "${PID_UA}" || true
if [[ "${ELAPSED}" -gt 1500 ]]; then
  echo "ERROR: unrelated visit insert took ${ELAPSED}ms — appears blocked by other visit lock" >&2
  exit 1
fi
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
do \$\$
begin
  if not exists (select 1 from service_visit_notifications where idempotency_key = 'r3-unrelated-confirmed' and state = 'pending') then
    raise exception 'unrelated visit notification should insert normally';
  end if;
end \$\$;
"

echo "==> R3: reverse-order deadlock check (insert then outside) ×5"
for i in $(seq 1 5); do
  VISIT_ID=$(sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -Atqc \
    "insert into public.service_visits(customer_id, booking_order_id, frequency, status, work_finished_at) values ('33333333-3333-3333-3333-333333333333', '44444444-4444-4444-4444-444444444444', 'one_time', 'work_finished', now()) returning id;" \
    | tr -d '[:space:]')
  KEY="r3-rev-${i}-$(date +%s%N)"
  if [[ ! "${VISIT_ID}" =~ ^[0-9a-f-]{36}$ ]]; then
    echo "ERROR: bad reverse VISIT_ID capture: '${VISIT_ID}'" >&2
    exit 1
  fi

  cat > "${TMPDIR}/r3rev_b.sql" <<SQL
BEGIN;
insert into public.service_visit_notifications(service_visit_id, customer_id, notification_type, state, idempotency_key)
values ('${VISIT_ID}'::uuid, '33333333-3333-3333-3333-333333333333', 'completed', 'pending', '${KEY}');
select pg_sleep(0.8);
COMMIT;
SQL

  cat > "${TMPDIR}/r3rev_a.sql" <<SQL
BEGIN;
select public.record_outside_visit_payment_with_audit(
  '${VISIT_ID}'::uuid,
  '11111111-1111-1111-1111-111111111111',
  'zelle', 435, 37, 0, 472, '2026-10-15',
  null, null, null, true, 'outside-payment:${VISIT_ID}:v1'
);
COMMIT;
SQL

  chmod a+r "${TMPDIR}/r3rev_a.sql" "${TMPDIR}/r3rev_b.sql"
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3rev_b.sql" >"${TMPDIR}/r3rev_b.out" 2>&1 &
  PID_REVB=$!
  sleep 0.2
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -f "${TMPDIR}/r3rev_a.sql" >"${TMPDIR}/r3rev_a.out" 2>&1 &
  PID_REVA=$!
  set +e
  wait "${PID_REVB}"; EXIT_REVB=$?
  wait "${PID_REVA}"; EXIT_REVA=$?
  set -e
  if [[ "${EXIT_REVB}" -ne 0 || "${EXIT_REVA}" -ne 0 ]]; then
    echo "ERROR: R3 reverse iter ${i} deadlock/failure (insert=${EXIT_REVB} outside=${EXIT_REVA})" >&2
    cat "${TMPDIR}/r3rev_b.out" >&2 || true
    cat "${TMPDIR}/r3rev_a.out" >&2 || true
    exit 1
  fi
  sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${DB_NAME}" -c "
  do \$\$
  declare st text; c int;
  begin
    select state into st from service_visit_notifications where idempotency_key = '${KEY}';
    if st is distinct from 'cancelled' then
      raise exception 'R3 reverse iter ${i}: expected cancelled after outside, got %', st;
    end if;
    select count(*) into c from service_visit_payments
      where service_visit_id = '${VISIT_ID}'::uuid and status = 'paid' and tax_source = 'manual';
    if c <> 1 then raise exception 'R3 reverse iter ${i}: expected paid outside payment'; end if;
  end \$\$;
  "
done
echo "R3 reverse-order ×5 passed (no deadlocks)"

echo "==> Migration lock_timeout fails closed under conflicting lock"
# SET LOCAL requires a transaction (Supabase applies each migration inside one).
# Drive the same file inside an explicit BEGIN/COMMIT here so lock_timeout is effective.
LOCK_DB="${DB_NAME}_lock"
sudo -u postgres dropdb --if-exists "${LOCK_DB}"
sudo -u postgres createdb "${LOCK_DB}"
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${LOCK_DB}" -c "
create table public.service_visit_payments (id int);
create table public.service_visit_pricing (id int);
create table public.service_visits (id int);
create table public.financial_audit_log (id int);
create table public.admin_users (id int);
create table public.booking_orders (id int);
"

# Hold an AccessExclusiveLock on service_visit_payments in a background session
# while the migration tries DDL (ADD COLUMN) with SET LOCAL lock_timeout = '5s'.
sudo -u postgres psql -d "${LOCK_DB}" -c "BEGIN; LOCK TABLE public.service_visit_payments IN ACCESS EXCLUSIVE MODE; SELECT pg_sleep(20); COMMIT;" \
  >"${TMPDIR}/holder.out" 2>&1 &
HOLDER_PID=$!
sleep 0.5

cat > "${TMPDIR}/migration_in_txn.sql" <<SQL
BEGIN;
\\i ${ROOT}/supabase/migrations/20261230120000_record_outside_payment.sql
COMMIT;
SQL
chmod a+r "${TMPDIR}/migration_in_txn.sql"

set +e
sudo -u postgres psql -v ON_ERROR_STOP=1 -d "${LOCK_DB}" \
  -f "${TMPDIR}/migration_in_txn.sql" \
  >"${TMPDIR}/migration_lock.out" 2>&1
MIG_RC=$?
set -e

wait "${HOLDER_PID}" || true

if [[ "${MIG_RC}" -eq 0 ]]; then
  echo "ERROR: migration should have timed out under conflicting lock" >&2
  cat "${TMPDIR}/migration_lock.out" >&2
  exit 1
fi
if ! grep -qiE 'lock timeout|canceling statement due to lock timeout' "${TMPDIR}/migration_lock.out"; then
  echo "ERROR: expected lock timeout in migration output" >&2
  cat "${TMPDIR}/migration_lock.out" >&2
  exit 1
fi

echo "CP-24 PG17 concurrent harness passed (db=${DB_NAME})"
