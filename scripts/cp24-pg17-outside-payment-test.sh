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
