# Payment safety migration (PR #39)

Migration: `supabase/migrations/20261230000000_add_payment_attempt_review_and_checkout_guard.sql`
Preflight: `docs/payment-safety-precheck.sql`

Prepared for review only. Do not apply without separate approval.

## Order

1. PR #40's `20261229230000` is applied first. This file sorts after it and touches no shared objects.
2. Run the preflight. Every `blocking` row must be `ok`.
3. Apply this exact file to Preview, then deploy this code. The code requires the new columns.

## Schema changes on `payment_attempts`

- Reservation: `checkout_idempotency_key` (unique) and `checkout_request_params` (jsonb, includes `expires_at`).
- `stripe_checkout_session_id` becomes nullable, only for a reserved attempt in `created` or `canceled`.
- Review: `review_required_at`, `review_reason_code` (12 fixed codes), `received_amount`, `received_subtotal`, `received_tax`, `received_currency`, `received_at`, `received_stripe_customer_id`. Stripe intent ids use the existing columns.
- A held attempt keeps `status = 'processing'`, enforced by a check constraint.
- Partial unique index `payment_attempts_one_live_per_booking_idx` over reserved attempts in `created`, `processing` or `completed`.
- Partial index `payment_attempts_review_required_idx`.
- Trigger `payment_attempts_guard` (`security invoker`): serializes per quote, rejects a new attempt while the booking has a live or completed attempt (legacy rows included) or while any booking from the same quote is under review, and makes reservation and review data write-once.

No existing rows, grants or policies change.

## Duplicate bookings from refreshed pages

Each page load generates a new `client_request_id`, so a refresh creates a new `booking_orders` row.

- Unresolved reviews block every booking made from the same quote, in the actions, on the booking page and in the database.
- After an offer closes, the quote's booking page offers to continue an open, previously authorized session.
- Open, processing or completed attempts on a *different* booking from the same quote are not blocked. Production already has quotes with several bookings, and blocking them would need a product decision.
- A newly created quote is a separate purchase.

## Rollback limitations

- Rolling back the application leaves the schema in place. Old code treats held attempts as processing.
- Old code inserts after creating the Stripe session. The guard rejects that insert when the booking already has a live attempt, including a stale `created` row whose expiry webhook was missed.
- An unattached reservation left by the new code blocks old code for that booking until it is canceled.
- Dropping the columns destroys review evidence. Restoring `NOT NULL` requires resolving rows without a session id first.
- There is no resolution workflow. Clearing a review needs an approved manual database change, because the trigger forbids it.

## Needs approval

- Applying the migration to Preview, then separately to production.
- The 31-minute technical expiry.
- Payment review details are visible to owner and operations admins.
- How reviews will be resolved.
