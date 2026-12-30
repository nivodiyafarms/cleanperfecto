# Payment safety migration (PR #39)

Migration: `supabase/migrations/20261230000000_add_payment_attempt_review_and_checkout_guard.sql`
Preflight: `docs/payment-safety-precheck.sql`

Prepared for review only. Do not apply without separate approval.

## Order

1. PR #40's `20261229230000` is applied first. This file sorts immediately afterward and touches no shared objects.
2. Run the preflight. Every `blocking` row must be `ok`.
3. Confirm the deploy checkout contains both `20261229230000` and this file, in that order.
4. Apply this exact file to Preview, then deploy this code. The code requires the new columns.
5. Do not apply this migration before #40 on either environment.

## Schema changes on `payment_attempts`

- Reservation: `checkout_idempotency_key` (unique) and `checkout_request_params` (jsonb, includes `expires_at`).
- `stripe_checkout_session_id` becomes nullable, only for a reserved attempt in `created` or `canceled`.
- Review: `review_required_at`, `review_reason_code` (12 fixed codes), `received_amount`, `received_subtotal`, `received_tax`, `received_currency`, `received_at`, `received_stripe_customer_id`. Stripe intent ids use the existing columns.
- A held attempt keeps `status = 'processing'`, enforced by a check constraint.
- Partial unique index `payment_attempts_one_live_per_booking_idx` over reserved attempts in `created`, `processing` or `completed`.
- Partial index `payment_attempts_review_required_idx`.
- Trigger `payment_attempts_guard` (`security invoker`, `search_path = ''`): serializes per quote, rejects a new attempt while the booking has a live or completed attempt (legacy rows included) or while any booking from the same quote is under review, and makes reservation and review data write-once.
- The migration sets `SET LOCAL lock_timeout = '5s'` and is safely repeatable: missing objects are created; existing objects are verified against the intended definition and abort on mismatch.

No existing rows, grants, policies or RLS change. No historical backfill.

## Duplicate bookings from refreshed pages

Each page load generates a new `client_request_id`, so a refresh creates a new `booking_orders` row.

- Unresolved reviews block every booking made from the same quote, in the actions, on the booking page and in the database.
- After an offer closes, the quote's booking page offers to continue an open, previously authorized session.
- Open, processing or completed attempts on a *different* booking from the same quote are not blocked. Production already has quotes with several bookings, and blocking them would need a product decision.
- A newly created quote is a separate purchase.

## Stale `created` attempts (read-only findings)

Preflight reported four `created` attempts older than 24 hours in each environment. None were cancelled, expired, updated or deleted during this work.

### Preview (`pitvmtsenkcuapixrilg`)

| Age | Mode | Booking status | Other live on same booking | Other live on same quote |
|---|---|---|---|---|
| ~96d | setup | awaiting_payment_method | 0 | 0 |
| ~94d | setup | awaiting_payment_method | 0 | 0 |
| ~74d | setup | awaiting_payment_method | 0 | 0 |
| ~9d | payment (ACH) | awaiting_payment | 0 | 0 |

### Production (`numabqpfnigejtdwpxng`)

| Age | Mode | Booking status | Other live on same booking | Other live on same quote |
|---|---|---|---|---|
| ~132d | payment | awaiting_payment | 0 | 1 |
| ~132d | setup | awaiting_payment_method | 0 | 2 |
| ~132d | payment (ACH) | awaiting_payment | 0 | 2 |
| ~132d | payment (card) | awaiting_payment | 0 | 2 |

### Could they block legitimate retries?

Yes, after this migration is applied, on a **per-booking** basis:

- The guard rejects a new reservation when the same booking already has any `created`, `processing` or `completed` attempt, including these legacy rows.
- They do **not** block other bookings from the same quote unless a review is held (these rows are not under review).
- Application reuse still asks Stripe about the session. An expired Stripe session is marked `expired` locally and frees the slot; a still-open session can be resumed if it matches.

### Safe reconciliation procedure (manual, after approval)

Do not cancel, expire, update or delete rows or Stripe sessions without an explicit approval for that environment.

1. For each stale attempt, retrieve the Stripe Checkout Session by `stripe_checkout_session_id` (Dashboard or API, test mode on Preview).
2. If Stripe reports `expired` / `canceled` and no PaymentIntent was paid / no SetupIntent succeeded, an approved operator may update only that attempt to `status = 'expired'` or `status = 'canceled'` so a legitimate retry can reserve again. Do not clear other columns.
3. If Stripe reports `open`, leave the row alone; the customer or support can finish that session, or an approved operator may expire the Stripe session first and then update the local status as above.
4. If Stripe reports a paid PaymentIntent or succeeded SetupIntent that was never fulfilled locally, treat it as a payment-review case: do not open another checkout; resolve with the procedure below.
5. Record the Stripe session id, Stripe status, local attempt id, booking id and operator in the change ticket.

## Controlled manual procedure: resolving a held payment

There is no admin resolution UI. The trigger makes review evidence write-once on the same row. Do not disable triggers or delete payment evidence.

### Shared prerequisites

1. Owner verifies the Stripe PaymentIntent / SetupIntent / Checkout Session in the Dashboard.
2. Confirm the local attempt has `review_required_at` set and `status = 'processing'`.
3. Work in a single audited SQL transaction with `SET LOCAL lock_timeout = '5s'`.
4. Preserve the original review columns on that attempt forever.

Because the same-row review fields cannot be changed, safe resolution that keeps evidence intact needs a **follow-up ledger row** (proposal below) before production. Without that schema addition, the only non-destructive options are operational (refund in Stripe, contact the customer) while leaving the hold in place — which continues to block checkouts for the quote.

### Proposed additive schema (report only — do not implement until approved)

```sql
-- PROPOSAL ONLY. Not in this migration.
create table public.payment_attempt_review_resolutions (
  id uuid primary key default gen_random_uuid(),
  payment_attempt_id uuid not null references public.payment_attempts (id),
  resolution_type text not null check (resolution_type in (
    'confirm_fulfill',
    'confirm_underpay_no_fulfill',
    'refunded_in_stripe',
    'setup_discarded',
    'left_on_hold'
  )),
  notes text not null,
  actor_admin_user_id uuid not null,
  stripe_refund_id text,
  created_at timestamptz not null default now()
);
-- Plus a narrow trigger change allowing status to move from processing -> completed
-- only when a resolution row of type confirm_fulfill exists; or processing -> canceled
-- only for setup_discarded / refunded_in_stripe after Stripe confirmation.
```

Until that (or an equivalent) is approved and applied, do **not** clear `review_*` columns and do **not** disable `payment_attempts_guard`.

### Case guidance (after the resolution ledger exists)

| Case | Stripe verification | Resolution |
|---|---|---|
| Legitimate payment incorrectly flagged | PI succeeded; amount/currency/customer match the booking | Record `confirm_fulfill`, then allow the approved status transition to `completed` and run the normal fulfillment path once. Keep original review columns. |
| Underpayment / incorrect amount | PI succeeded for a different amount | Record `confirm_underpay_no_fulfill`. Do not fulfill. Contact the customer; optional Stripe refund recorded as `refunded_in_stripe` with `stripe_refund_id`. |
| Customer refund | Refund issued in Stripe | Record `refunded_in_stripe` with the refund id. Do not fulfill. Leave review evidence. |
| Setup-only mismatch, no money collected | SetupIntent not charged | Record `setup_discarded` after confirming no PaymentIntent. Allow cancel of that attempt only; customer may start a new booking once the hold is formally released per the approved ledger rules. |

### Audit trail

- Original `review_required_at`, `review_reason_code`, `received_*`, and Stripe ids stay on `payment_attempts`.
- Each resolution inserts a new ledger row (who, when, type, notes, optional refund id).
- Prefer also logging through the existing financial/admin audit mechanisms when a fulfillment or refund is involved.

## Rollback limitations

- Rolling back the application leaves the schema in place. Old code treats held attempts as processing.
- Old code inserts after creating the Stripe session. The guard rejects that insert when the booking already has a live attempt, including a stale `created` row whose expiry webhook was missed.
- An unattached reservation left by the new code blocks old code for that booking until it is canceled.
- Dropping the columns destroys review evidence. Restoring `NOT NULL` requires resolving rows without a session id first.
- Clearing a review on the same row is forbidden by the trigger; production release needs the resolution ledger (or an approved equivalent) first.

## Needs approval

- Applying the migration to Preview, then separately to production.
- The 31-minute technical expiry.
- Payment review details are visible to owner and operations admins.
- The proposed `payment_attempt_review_resolutions` ledger (or an alternative) before production.
- Reconciling the stale `created` attempts listed above.
