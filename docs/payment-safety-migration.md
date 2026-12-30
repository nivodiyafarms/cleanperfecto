# Payment safety migration (PR #39)

Migration: `supabase/migrations/20261230000000_add_payment_attempt_review_and_checkout_guard.sql`
Preflight: `docs/payment-safety-precheck.sql`

Prepared for review only. Do not apply without separate approval.

## Order

1. PR #40's `20261229230000` is applied first (Preview already has it; production must apply #40 before this file). This file sorts immediately afterward and touches no shared objects with #40.
2. Run the preflight. Every `blocking` row must be `ok`.
3. Confirm the deploy checkout contains both `20261229230000` and this file, in that order.
4. Apply this exact file to Preview in a single transaction, then deploy this code. The code requires the new columns, ledger, and resolve RPC.
5. Do not apply this migration before #40 on either environment.

## Schema changes

### On `payment_attempts`

- Reservation: `checkout_idempotency_key` (unique) and `checkout_request_params` (jsonb, includes `expires_at`).
- `stripe_checkout_session_id` becomes nullable, only for a reserved attempt in `created` or `canceled`.
- Review evidence (write-once): `review_required_at`, `review_reason_code` (12 fixed codes), `received_amount`, `received_subtotal`, `received_tax`, `received_currency`, `received_at`, `received_stripe_customer_id`.
- A held attempt starts as `status = 'processing'`. After a terminal resolution it may become `completed` (`payment_verified`) or `canceled` (`payment_refunded` / `setup_discarded`).
- Partial unique index `payment_attempts_one_live_per_booking_idx` over reserved non-review attempts in `created` / `processing` / `completed`.
- Trigger `payment_attempts_guard`: serializes per quote; blocks new reservations while any booking from the same quote has an **unresolved** review; makes reservation and review evidence write-once; allows status transitions only when a matching resolution row exists.

### Resolution ledger `payment_attempt_review_resolutions`

Append-only table (RLS enabled; no `anon` / `authenticated` / `public` write access; `service_role` insert+select only; UPDATE/DELETE forbidden by trigger).

| Column | Purpose |
|---|---|
| `payment_attempt_id` | Held attempt (unique — one terminal resolution) |
| `resolution_type` | `payment_verified` \| `payment_refunded` \| `setup_discarded` |
| `reason` | Operator notes (required) |
| `resolved_by_admin_user_id` | Resolving owner/admin identity |
| `resolved_at` | Timestamp |
| `stripe_payment_intent_id` / `stripe_refund_id` / `stripe_setup_intent_id` | Verified Stripe references |
| `verified_amount` / `verified_currency` | Verified amounts (required for payment resolutions) |

Atomic RPC: `public.resolve_payment_attempt_review(...)` (execute granted only to `service_role`).

The migration sets `SET LOCAL lock_timeout = '5s'`, validates existing column types/precision/nullability, creates missing objects, and **refuses** incompatible existing function/constraint/index/trigger definitions rather than silently overwriting them.

No existing payment rows, grants, policies or RLS on `payment_attempts` change. No historical backfill. Stale `created` attempts are not modified by this migration.

## Unresolved vs resolved

- **Unresolved** = `review_required_at IS NOT NULL` and no ledger row. Blocks checkouts for every booking from the same quote (actions, booking page, guard).
- **Resolved** = ledger row present. Original review evidence stays on `payment_attempts`. The quote-level block is released. Admin Quotes badges/filters use unresolved only; quote detail can show resolved history.

## Controlled owner-authorized resolution procedure

No admin resolution UI in this PR. Use the service-role RPC after Stripe Dashboard verification. Work in one audited change ticket.

Shared prerequisites:

1. Owner verifies the Stripe PaymentIntent / SetupIntent / Checkout Session / Refund in the Dashboard.
2. Confirm the local attempt has `review_required_at` set and `status = 'processing'`.
3. Call `resolve_payment_attempt_review` with the resolving admin user id and notes. Never disable triggers or delete review evidence.
4. Do **not** release a hold because a refund was merely initiated. Stripe refunds can remain `pending`. Require a **succeeded** full refund whose settled amount matches `received_amount`.

| Case | Stripe verification | RPC | After RPC |
|---|---|---|---|
| Legitimate payment incorrectly flagged | PI `succeeded`; amount/currency/customer match the booking | `payment_verified` + PI id + verified amount/currency | Status → `completed`. Run the normal fulfillment path **exactly once** (idempotent retry OK if interrupted). Keep review columns. |
| Customer full refund | Refund `succeeded` for the **full** `received_amount` | `payment_refunded` + PI id + refund id + verified amount/currency equal to received | Status → `canceled`. Do **not** fulfill. Quote hold released. |
| Setup-only, no money | No PaymentIntent / no funds received | `setup_discarded` | Status → `canceled`. Customer may start another booking. |
| Underpay / partial refund / pending refund / unresolved discrepancy | — | **Do not resolve** | Remains under review until a separately approved resolution path exists. |

Unauthorized callers (missing admin id / wrong grants) fail. Concurrent resolutions cannot both succeed (unique index + row lock).

## Stale `created` attempts (read-only findings)

Preflight reported four `created` attempts older than 24 hours in each environment. **None were cancelled, expired, updated or deleted during this work.**

### Could they block legitimate retries?

Yes, after this migration is applied, on a **per-booking** basis:

- The guard rejects a new reservation when the same booking already has any `created`, `processing` or `completed` attempt, including these legacy rows.
- They do **not** block other bookings from the same quote unless an unresolved review is held.
- Application reuse still asks Stripe about the session. An expired Stripe session is marked `expired` locally and frees the slot; a still-open session can be resumed if it matches.
- **Never infer** successful payment, cancellation, or expiration from age alone.

### Safe reconciliation (manual, after approval)

1. Retrieve the Stripe Checkout Session by `stripe_checkout_session_id`.
2. If Stripe reports `expired` / `canceled` and no PI was paid / no SetupIntent succeeded, an approved operator may update only that attempt to `status = 'expired'` or `'canceled'`. Do not clear other columns.
3. If Stripe reports `open`, leave the row (or expire the Stripe session first, then update local status).
4. If Stripe reports paid/succeeded with no local fulfillment, treat as payment review — do not open another checkout.
5. Record session id, Stripe status, local attempt id, booking id and operator in the change ticket.

## Deployment and application rollback risks

- Rolling back the application leaves the schema in place. Old code treats held attempts as processing and does not understand the ledger.
- Old code inserts after creating the Stripe session. The guard rejects that insert when the booking already has a live attempt, including a stale `created` row whose expiry webhook was missed.
- An unattached reservation left by the new code blocks old code for that booking until it is canceled.
- Dropping columns or the ledger destroys review/resolution evidence.
- Restoring `stripe_checkout_session_id NOT NULL` requires resolving rows without a session id first.
- Production must apply #40 first (104 → 105), then this file after approval (105 → 106). Preview today: 105 with #40 applied; this file is the only pending migration.

## Needs approval

- Applying this migration to Preview only (expected: 106 versions), then Stripe test-mode verification.
- Production remains on hold until #40 is applied there first and Suyash approves the final tested build.
- Reconciling the stale `created` attempts listed above (separate approval per environment).
