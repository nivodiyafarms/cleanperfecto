# Payment safety migration (PR #39)

Migration: `supabase/migrations/20261230000000_add_payment_attempt_review_and_checkout_guard.sql`
Preflight: `docs/payment-safety-precheck.sql`

Prepared for review only. Do not apply without separate approval.

## Deployment order

1. PR #40's `20261229230000` must already be applied. This file sorts immediately after it.
2. Run the preflight. Every `blocking` row must be `ok`. It expects 105 applied migrations with `20261229230000` as the latest.
3. Confirm the checkout contains both files and that `20261230000000` is the only pending migration. Compare its SHA-256 with the approved checksum.
4. Apply the file in a single transaction and record version `20261230000000`. The MCP `apply_migration` tool assigns its own timestamp version, so use a method that keeps this version. Afterwards there must be 106 versions.
5. Deploy this code immediately afterwards.
6. On Preview, verify card setup, prepaid card, ACH, mismatch handling and each resolution type in Stripe test mode.

Production stays on hold until #40 is applied there and Suyash approves the final tested build.

## Schema changes

On `payment_attempts`:

- Reservation: `checkout_idempotency_key` (unique) and `checkout_request_params` (jsonb, includes `expires_at`).
- `stripe_checkout_session_id` becomes nullable, only for a reserved attempt in `created` or `canceled`.
- Review evidence: `review_required_at`, `review_reason_code` (12 fixed codes), `received_amount`, `received_subtotal`, `received_tax`, `received_currency`, `received_at`, `received_stripe_customer_id`.
- `review_resolved_at`. A review is unresolved while `review_required_at` is set and `review_resolved_at` is null. An unresolved attempt is `processing`; a resolved one is `completed` or `canceled`.
- `payment_attempts_one_live_per_booking_idx` allows one live reserved attempt per booking. `payment_attempts_review_required_idx` covers unresolved reviews.
- `payment_attempts_guard` serializes per quote, rejects a new attempt while the booking has a live or completed attempt (legacy rows included) or while any booking from the quote has an unresolved review, and freezes reservation and review data.
- `payment_attempts_keep_review_evidence` blocks deletion of any reviewed attempt.

Resolution objects:

- `payment_attempt_review_resolutions`: append-only ledger, one row per attempt. It stores type, reason, the resolving `admin_users` id and role, timestamp, Stripe PaymentIntent, refund or SetupIntent id, Stripe status, verified amounts and currency. RLS is on with no policies. `service_role` can only read it.
- `resolve_payment_attempt_review`: the only writer. `security definer` with an empty `search_path`, executable only by `service_role`. It requires an active `owner_admin` (or legacy `admin`) and writes the ledger row, the status change and any fulfillment job in one transaction.

### Repeatability

`SET LOCAL lock_timeout = '5s'` and a fixed `search_path` apply only inside the transaction. Missing objects are created. Existing columns are compared on type, precision, scale, nullability and default. Constraints, indexes, triggers and functions are compared exactly. Any mismatch aborts the whole migration and nothing is overwritten.

No existing rows, grants, policies or RLS on existing tables change. There is no backfill.

## Duplicate bookings from refreshed pages

Each page load generates a new `client_request_id`, so a refresh creates a new `booking_orders` row.

- Unresolved reviews block every booking made from the same quote, in the actions, on the booking page and in the database.
- After an offer closes, the quote's booking page offers to continue an open, previously authorized session.
- Open, processing or completed attempts on a *different* booking from the same quote are not blocked. Production already has quotes with several bookings, and blocking them would need a product decision.
- A newly created quote is a separate purchase.

## Resolving a held payment (owner only)

There is no admin resolution interface. An owner calls one endpoint from a signed-in admin browser tab. The endpoint takes the owner's identity from the session and reads all Stripe evidence itself. It never creates charges or refunds.

Do not call `resolve_payment_attempt_review` directly in SQL, because that skips the live Stripe check. Never disable triggers or edit or delete review evidence.

### Allowed outcomes

| Type | Requirements | Result |
|---|---|---|
| `payment_verified` | Prepaid booking in `awaiting_payment` with no package. PaymentIntent `succeeded`, no refund or dispute, no other live or paid attempt on the booking. Identity, customer, currency, authorization, subtotal, tax and received amount all pass the normal checks. | Attempt `completed`. The package is activated once through the normal fulfillment code. |
| `payment_refunded` | Exactly one refund on the PaymentIntent (ignoring failed or canceled ones), with status `succeeded`, for the full amount received in the same currency. | Attempt `canceled`. Nothing is fulfilled and the hold is released. |
| `setup_discarded` | Setup mode locally and in Stripe, with no PaymentIntent and no funds recorded. | Attempt `canceled`. The customer can book again. |

The only check an owner can waive is `offer_window_mismatch`. Other reasons can be verified only if the original problem no longer exists, for example a rival attempt that has since expired.

Underpayments, overpayments, currency or customer mismatches, disputes, pending refunds and partial refunds stay under review. The only approved way out for a payment that cannot be verified is a full refund. Any other outcome needs a separately approved change.

### Procedure

1. Open the quote in `/admin/quotes` and copy the **Review ID**. Inspect the Stripe reference in the Stripe Dashboard.
2. For a refund, issue one full refund manually in the Stripe Dashboard and wait until its status is `succeeded`. Initiating a refund is not enough. Refunds, especially ACH, can stay `pending`. Copy the refund id.
3. In the same signed-in admin tab, run this in the browser console:

```js
await fetch("/admin/payment-reviews/resolve", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    paymentAttemptId: "<Review ID>",
    resolutionType: "payment_refunded", // or "payment_verified" or "setup_discarded"
    stripeRefundId: "re_...",           // payment_refunded only
    reason: "What was checked and why this outcome was approved",
  }),
}).then(async (r) => console.log(r.status, await r.text()));
```

4. Interpret the response:
   - `200`: resolved. For `payment_verified`, the booking is fulfilled.
   - `202`: the resolution is saved and fulfillment is pending. Repeat the same request. If a worker crashed, wait five minutes for its lease to expire.
   - `409`: refused. The message explains why and the hold remains.
   - `403`: not an owner, or the request did not come from the site.
   - `500`: check the quote page, then repeat the same request. Repeating never creates a second resolution.
5. Confirm the quote page shows the review under **Resolved payment reviews**. After a refund or discard, tell the customer they can book again.

### Fulfillment and recovery

A `payment_verified` resolution queues a job `payment_review_resolution:<id>` in `stripe_webhook_events` in the same transaction. The job rechecks Stripe before activating the package. The webhook claim lease, the unique package per booking and the conditional status change keep fulfillment to one. Ordinary Stripe events for a reviewed attempt are ignored permanently.

The retry cron `/api/cron/retry-stuck-webhook-events` also picks up unfinished jobs. Preview has no cron, so repeat the request there.

```sql
-- Read-only: verified reviews whose fulfillment has not finished.
select stripe_event_id, processing_status, failure_reason, received_at
from public.stripe_webhook_events
where event_type = 'cleanperfecto.payment_review.fulfill' and processing_status <> 'processed';
```

## Stale `created` attempts

This migration and this work leave existing stale attempts unchanged. Age alone never means paid, canceled or expired. When a customer retries the same booking, the application asks Stripe about the session and marks it expired only if Stripe reports it expired. A reservation with no recorded session is canceled only after a Stripe search finds no session for it and any in-flight create request has had time to finish.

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

These ages are from the earlier read-only check. A stale row blocks a new reservation only on the same booking, and only until a retry reconciles it with Stripe. Any manual cleanup needs separate approval and Stripe confirmation for each session.

## Deployment risks

- The new code needs the new columns and ledger. Deploying it first breaks checkout and the admin quote pages. Until the migration is on Preview, the Vercel preview of this branch has that problem.
- Between migration and deploy, old code creates a Stripe session before inserting the attempt. The guard can reject that insert when the booking already has a live attempt, leaving an unused session that expires in Stripe.
- The migration briefly takes exclusive locks on `payment_attempts` and lighter locks on `admin_users`. It gives up after five seconds and rolls back if blocked.
- Reviewed attempts and admins who resolved one can no longer be deleted. Deactivate such admins instead.

## Application rollback risks

Rolling back the application leaves the schema in place.

- Old code treats unresolved attempts as `processing` and has no way to resolve them.
- Old code does not check reviews across bookings from the same quote. The guard still rejects the insert, after a Stripe session was created.
- An unattached reservation left by the new code blocks old code on that booking.
- If old code's retry cron picks up a queued fulfillment job, it marks the job processed without fulfilling it. Finish every job before rolling back. If one was consumed, the booking stays `awaiting_payment` with a `completed` attempt and needs an approved repair.
- Dropping the schema destroys evidence. Prefer fixing forward.

## Limitations

- The database trusts the Stripe evidence supplied by the server. Anyone holding the service role key could call the resolver with invented evidence.
- A resolution is final. If a payment is refunded or disputed after verification but before fulfillment, the job keeps failing and needs an approved repair.
- A refund that fails in Stripe after being reported `succeeded` does not reopen the review. Several partial refunds that add up to the full amount are not accepted.
- A discarded setup leaves the card attached in Stripe. It is not saved as the customer's default.
- After a refund or discard the old booking stays in its awaiting status. No customer email is sent.
- If a crash happens right after the booking status changes, the confirmation email, documents and consent request can be missed. The package itself exists.
- The admin review list shows at most 200 rows.

## Needs approval

- Applying the migration to Preview, then separately to production.
- The 31-minute technical expiry.
- Payment review details, including resolution notes, are visible to owner and operations admins.
