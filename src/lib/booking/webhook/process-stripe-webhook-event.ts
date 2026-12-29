import type Stripe from "stripe";
import type { AgreedQuoteInvitationRepository } from "@/lib/instant-quote/agreed-quote-invitation-repository";
import type { SchedulingRepository } from "@/lib/scheduling/repository";
import { roundToCents } from "@/lib/pricing/money";
import { enqueueConsentRequest } from "@/lib/consent/enqueue-consent-request";
import type { ConsentRepository } from "@/lib/consent/consent-repository";
import { type PaymentMode, resolvePaymentMode } from "@/lib/config/runtime-env";
import { fulfillNormalBooking } from "../fulfill-normal-booking";
import { sendPrepaidPackageSuccessEmails } from "../email/send-prepaid-package-success-emails";
import type { BookingRepository } from "../repository";
import {
  validatePrepaidCheckoutSettlement,
  validateSetupCheckoutSettlement,
} from "../checkout-settlement-validation";
import { parseTrustedOfferInstant, resolveLockedOfferPercent } from "../resolve-quote-offer-as-of";
import type { PrepaidFrequency } from "../types";
import { reconcileVisitPayment, reconcileVisitPaymentRefund } from "@/lib/payments/reconcile-visit-payment";
import type { VisitPaymentGateway } from "@/lib/payments/visit-payment-gateway";
import { issueDocumentsForPackagePurchase } from "@/lib/invoicing/issue-documents-for-package-purchase";
import { formatPaymentMethodDisplayFromStripe } from "@/lib/invoicing/format-payment-method-display";
import { onPaymentMethodSaved, onQualifyingPaymentReversed } from "@/lib/referrals/production-hooks";
import { resolveWebhookFulfillmentDecision } from "./webhook-fulfillment-guard";

const PREPAID_FREQUENCIES = new Set<PrepaidFrequency>(["weekly", "biweekly", "every_4_weeks"]);

function bookingOrderIdFromSession(session: Stripe.Checkout.Session): string | null {
  return session.metadata?.booking_order_id ?? null;
}

function intentIdOf(value: string | { id: string } | null): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

/**
 * Captures which PaymentMethod a succeeded SetupIntent actually resulted
 * in — Payments V1's fix for a gap in the original booking setup flow,
 * which retrieved the SetupIntent but never read/persisted `.payment_method`
 * anywhere. This is the one thing that makes a later post-completion Pay
 * Per Cleaning charge (or Update Payment Method) possible: the authoritative
 * saved PaymentMethod, resolved server-side from a VERIFIED succeeded
 * SetupIntent, never from anything client-supplied. Best-effort (never
 * throws) — a failure here must never turn a successful setup into a
 * failed webhook delivery.
 */
async function capturePaymentMethodFromSetupIntent(stripe: Stripe, repo: BookingRepository, customerId: string, setupIntent: Stripe.SetupIntent): Promise<void> {
  const paymentMethodId = intentIdOf(setupIntent.payment_method as string | { id: string } | null);
  if (!paymentMethodId) return;

  const paymentMethod = await stripe.paymentMethods.retrieve(paymentMethodId);
  // Fail closed: Pay Per Cleaning's post-cleaning PaymentIntent is
  // card-only (visit-payment-gateway.ts), so a non-card PaymentMethod must
  // never become this customer's stored default — a null card brand/last4
  // is NOT proof of usability, it's simply absent for a non-card type.
  // The setup Checkout Session is now restricted to payment_method_types:
  // ["card"] (see createSetupCheckoutSession), so this should not occur
  // going forward; this check is the defense-in-depth backstop.
  if (paymentMethod.type !== "card") {
    console.warn(`[webhook] setup session resulted in a non-card PaymentMethod (type=${paymentMethod.type}) for customer ${customerId} — not persisting as default`);
    return;
  }
  await repo.setCustomerDefaultPaymentMethod(customerId, {
    stripePaymentMethodId: paymentMethodId,
    brand: paymentMethod.card?.brand ?? null,
    last4: paymentMethod.card?.last4 ?? null,
    expMonth: paymentMethod.card?.exp_month ?? null,
    expYear: paymentMethod.card?.exp_year ?? null,
  });
  await onPaymentMethodSaved(customerId, paymentMethodId);

  const stripeCustomerId = intentIdOf(setupIntent.customer as string | { id: string } | null);
  if (stripeCustomerId) {
    await stripe.customers.update(stripeCustomerId, { invoice_settings: { default_payment_method: paymentMethodId } });
  }
}

/**
 * A setup-mode Checkout Session created by the customer-portal Update
 * Payment Method flow (see src/lib/payments/create-payment-method-setup.ts)
 * — tagged `metadata.purpose = 'update_payment_method'` specifically so
 * this branch never requires (or looks for) a booking_order_id. Any
 * pending visit-payment tip selection is untouched by this entirely
 * (nothing here writes to service_visit_payments).
 */
async function handlePaymentMethodUpdateSetupCompleted(stripe: Stripe, repo: BookingRepository, session: Stripe.Checkout.Session): Promise<void> {
  const setupIntentId = intentIdOf(session.setup_intent);
  const customerId = session.metadata?.customer_id ?? null;
  if (!setupIntentId || !customerId) return;

  const setupIntent = await stripe.setupIntents.retrieve(setupIntentId);
  if (setupIntent.status !== "succeeded") return;

  await capturePaymentMethodFromSetupIntent(stripe, repo, customerId, setupIntent);
}

/**
 * Setup mode: confirming payment method setup, never payment. Only a
 * verified SetupIntent status of 'succeeded' moves the booking order to
 * pending_confirmation — bare checkout.session.completed is not
 * sufficient (see the approved plan's §3).
 *
 * Scheduling integration point (Scheduling + Package Management milestone):
 * once setup succeeds, creates the initial 'requested' service_visits row
 * for this normal booking — see create-requested-visit-from-booking.ts.
 * Deliberately called BEFORE the booking_orders status transition below,
 * not after: create-requested-visit-from-booking.ts is itself idempotent
 * (safe to call again), so if it succeeds here but the status update fails/
 * retries, a Stripe retry's call to this function is a harmless no-op while
 * the status update proceeds normally. Doing it in the other order would
 * mean a visit-creation failure on the FIRST attempt could never be
 * retried — a later retry finds status already advanced and, since
 * updateBookingOrderStatus's `changed` gate below only fires on the run
 * that performs the real transition, would silently skip visit creation
 * forever. schedulingRepo is optional so existing tests that don't care
 * about scheduling behavior are unaffected; the production route always
 * supplies it (see src/app/api/stripe/webhook/route.ts).
 */
async function handleSetupSessionCompleted(
  stripe: Stripe,
  repo: BookingRepository,
  session: Stripe.Checkout.Session,
  bookingOrderId: string,
  schedulingRepo?: SchedulingRepository,
  consentRepo?: ConsentRepository,
  agreedQuoteInvitationRepo?: AgreedQuoteInvitationRepository
): Promise<void> {
  const setupIntentId = intentIdOf(session.setup_intent);
  if (!setupIntentId) return;

  const setupIntent = await stripe.setupIntents.retrieve(setupIntentId);
  if (setupIntent.status !== "succeeded") {
    // Not yet — leave the attempt as-is; a later event (or Stripe retry of
    // this same event, per the claim-webhook-event crash-recovery design)
    // will re-check. Transient — do not mark failed.
    return;
  }

  const paymentAttempt = await repo.findPaymentAttemptBySessionId(session.id);
  const bookingOrder = await repo.findBookingOrderById(bookingOrderId);
  if (!paymentAttempt || !bookingOrder) {
    // Missing local rows is unexpected; throw so the webhook stays retryable.
    throw new Error(
      `[booking] setup settlement missing payment_attempt or booking_order for session ${session.id} / booking ${bookingOrderId}`
    );
  }

  const snapshotInput = bookingOrder.pricingSnapshot?.input;
  const snapshotResult = bookingOrder.pricingSnapshot?.result;
  const trustedAsOf =
    parseTrustedOfferInstant(snapshotInput?.asOf as unknown) ??
    parseTrustedOfferInstant(snapshotResult?.calculatedAt) ??
    new Date(session.created * 1000);
  const locked = resolveLockedOfferPercent(trustedAsOf, snapshotResult);

  const validation = validateSetupCheckoutSettlement({
    bookingOrderId,
    session: {
      id: session.id,
      metadata: session.metadata,
      customer: session.customer as string | { id: string } | null,
      created: session.created,
      expires_at: session.expires_at ?? null,
    },
    paymentAttempt: {
      bookingOrderId: paymentAttempt.bookingOrderId,
      stripeCheckoutSessionId: paymentAttempt.stripeCheckoutSessionId,
      stripeCustomerId: paymentAttempt.stripeCustomerId,
    },
    setupIntentStatus: setupIntent.status,
    lockedOfferPercent: locked.percent,
    offerType: locked.offerType,
  });

  if (!validation.ok) {
    // Permanent identity/promo failures: preserve SetupIntent evidence, do
    // not fulfill, do not throw (avoid infinite Stripe retries). Transient
    // "not succeeded yet" is handled above with an early return.
    console.error(
      `[booking] setup settlement validation failed for booking_order ${bookingOrderId}: ${validation.reason} — not fulfilling; payment_attempt kept with setup_intent evidence`
    );
    await repo.updatePaymentAttemptBySessionId(session.id, {
      status: "failed",
      stripeSetupIntentId: setupIntentId,
    });
    return;
  }

  await repo.updatePaymentAttemptBySessionId(session.id, {
    status: "completed",
    stripeSetupIntentId: setupIntentId,
  });

  // Payments V1: capture the resulting PaymentMethod regardless of whether
  // schedulingRepo is wired — best-effort, never blocks the existing
  // booking-confirmation flow below.
  await capturePaymentMethodFromSetupIntent(stripe, repo, bookingOrder.customerId, setupIntent).catch(() => {});

  // Visit creation, the awaiting_payment_method -> pending_confirmation
  // transition, agreed-quote completion, confirmation emails and the
  // Service Consent request all live in the shared fulfillment used by the
  // card-less booking path too (see fulfill-normal-booking.ts). Only
  // 'awaiting_payment_method' is accepted here, exactly as before: a
  // booking already fulfilled card-lessly (pending_confirmation) is left
  // untouched by a delayed/stale setup webhook, so nothing is duplicated.
  await fulfillNormalBooking(
    { repo, schedulingRepo, consentRepo, agreedQuoteInvitationRepo },
    bookingOrderId,
    { fromStatuses: ["awaiting_payment_method"] }
  );
}

/**
 * Payment mode: only session.payment_status === "paid" (optionally
 * cross-verified against the PaymentIntent) counts as a verified payment.
 * Activation is independently idempotent via prepaid_packages'
 * booking_order_id UNIQUE constraint — a redelivered/duplicate event can
 * never create a second package.
 */
async function finalizeVerifiedPayment(
  stripe: Stripe,
  repo: BookingRepository,
  session: Stripe.Checkout.Session,
  bookingOrderId: string,
  schedulingRepo?: SchedulingRepository,
  consentRepo?: ConsentRepository,
  paymentGateway?: VisitPaymentGateway,
  agreedQuoteInvitationRepo?: AgreedQuoteInvitationRepository
): Promise<void> {
  const paymentIntentId = intentIdOf(session.payment_intent);
  let paymentMethod: Stripe.PaymentMethod | null = null;
  if (paymentIntentId) {
    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ["payment_method"] });
    if (paymentIntent.status !== "succeeded") {
      return;
    }
    paymentMethod = (paymentIntent.payment_method as Stripe.PaymentMethod | null) ?? null;
  }

  const bookingOrder = await repo.findBookingOrderById(bookingOrderId);
  const paymentAttempt = await repo.findPaymentAttemptBySessionId(session.id);
  if (!bookingOrder || !paymentAttempt) {
    // Missing local rows — retryable (transient read/replication), not a
    // silent fulfill.
    throw new Error(
      `[booking] prepaid settlement missing payment_attempt or booking_order for session ${session.id} / booking ${bookingOrderId}`
    );
  }

  if (
    bookingOrder.bookingType !== "prepaid_package" ||
    bookingOrder.prepaidPackageTotal === null ||
    bookingOrder.effectivePricePerVisit === null ||
    !PREPAID_FREQUENCIES.has(bookingOrder.frequency as PrepaidFrequency)
  ) {
    return;
  }

  const snapshotInput = bookingOrder.pricingSnapshot?.input;
  const snapshotResult = bookingOrder.pricingSnapshot?.result;
  const trustedAsOf =
    parseTrustedOfferInstant(snapshotInput?.asOf as unknown) ??
    parseTrustedOfferInstant(snapshotResult?.calculatedAt) ??
    new Date(session.created * 1000);
  const locked = resolveLockedOfferPercent(trustedAsOf, snapshotResult);

  // Fail-closed: amount/currency/identity/promo-window validation. Promo
  // window uses session.created (never webhook arrival), so delayed ACH is
  // honored when the session was opened inside the authorized window.
  // A $500 charge against a $600 authorization must NEVER activate a $600
  // package. We do not auto-refund or discard payment evidence.
  const validation = validatePrepaidCheckoutSettlement({
    bookingOrderId,
    session: {
      id: session.id,
      metadata: session.metadata,
      customer: session.customer as string | { id: string } | null,
      currency: session.currency,
      amount_subtotal: session.amount_subtotal ?? null,
      amount_total: session.amount_total ?? null,
      total_details: session.total_details ?? null,
      created: session.created,
      expires_at: session.expires_at ?? null,
      payment_status: session.payment_status,
    },
    paymentAttempt: {
      bookingOrderId: paymentAttempt.bookingOrderId,
      stripeCheckoutSessionId: paymentAttempt.stripeCheckoutSessionId,
      stripeCustomerId: paymentAttempt.stripeCustomerId,
      amount: paymentAttempt.amount,
      currency: paymentAttempt.currency,
    },
    lockedOfferPercent: locked.percent,
    offerType: locked.offerType,
  });

  if (!validation.ok) {
    // Preserve PaymentIntent evidence on the attempt; leave booking in
    // awaiting_payment. Mark attempt failed so ops can see it via existing
    // payment_attempts + stripe_webhook_events ledgers. Do NOT activate.
    // Permanent mismatches return without throwing so Stripe does not retry
    // forever; there is no dedicated admin mismatch-review queue yet
    // (reported separately — would need a migration/new workflow).
    console.error(
      `[booking] prepaid settlement validation FAILED for booking_order ${bookingOrderId}: ${validation.reason} — NOT activating package; payment evidence preserved on payment_attempt`
    );
    await repo.updatePaymentAttemptBySessionId(session.id, {
      status: "failed",
      ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}),
    });
    return;
  }

  await repo.updatePaymentAttemptBySessionId(session.id, {
    status: "completed",
    ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}),
  });

  // Authoritative Stripe-reported amounts. packageTotalPaid stays the
  // pricing-engine prepaidPackageTotal (unchanged prepaid pricing) — the
  // settlement validator already confirmed session.amount_subtotal matches
  // the payment_attempt authorized charge (including ACH incentive).
  const principal = bookingOrder.prepaidPackageTotal;
  const taxAmount = session.total_details?.amount_tax !== undefined && session.total_details?.amount_tax !== null ? roundToCents(session.total_details.amount_tax / 100) : null;
  const totalAmountPaid = session.amount_total !== undefined && session.amount_total !== null ? roundToCents(session.amount_total / 100) : null;

  let stripeTaxTransactionId: string | null = null;
  if (paymentGateway && paymentIntentId) {
    // Best-effort — mirrors refund-prepaid-package.ts's own live lookup;
    // persisting it here too just avoids that flow needing a fresh Stripe
    // round trip later. A lookup failure must never turn a successful
    // package purchase into a failed webhook delivery.
    try {
      const association = await paymentGateway.findTaxAssociation(paymentIntentId);
      stripeTaxTransactionId = association?.committedTransactionId ?? null;
    } catch (error) {
      console.error(`[booking] failed to look up Stripe Tax association for prepaid package booking_order ${bookingOrderId}:`, error);
    }
  }

  const { inserted } = await repo.activatePrepaidPackage({
    customerId: bookingOrder.customerId,
    bookingOrderId: bookingOrder.id,
    frequency: bookingOrder.frequency as PrepaidFrequency,
    packageTotalPaid: principal,
    effectivePricePerVisit: bookingOrder.effectivePricePerVisit,
    taxAmount,
    totalAmountPaid,
    stripeTaxTransactionId,
  });

  const changed = await repo.updateBookingOrderStatus(bookingOrderId, "awaiting_payment", "payment_completed");

  // Same unconditional, non-best-effort completion hook as
  // handleSetupSessionCompleted — see that function's comment for the
  // full rationale. Placed after the status transition (never gated
  // behind `inserted && changed`), since the plan's own crash-recovery
  // scenario is specifically "booking_orders already updated, invitation
  // not yet" — this ordering is what that scenario assumes.
  if (agreedQuoteInvitationRepo) {
    await agreedQuoteInvitationRepo.markAgreedQuoteInvitationCompletedByBookingOrderId(bookingOrderId, new Date());
  }

  if (inserted && changed) {
    await sendPrepaidPackageSuccessEmails(repo, bookingOrderId).catch(() => {});

    // Best-effort — issuing the invoice/receipt paperwork must never be
    // mistaken for (or roll back) the package activation itself, which
    // already committed above.
    if (schedulingRepo) {
      const purchasedPackage = await schedulingRepo.findPrepaidPackageByBookingOrderId(bookingOrderId);
      if (purchasedPackage) {
        const paymentMethodDisplay = formatPaymentMethodDisplayFromStripe(paymentMethod);
        await issueDocumentsForPackagePurchase(schedulingRepo, purchasedPackage, paymentMethodDisplay, paymentIntentId).catch((error) => {
          console.error(`[booking] failed to issue invoice/receipt for prepaid_packages ${purchasedPackage.id}:`, error);
        });
      }
    }

    // Consent request — no real service_visit exists yet for a package at
    // this point (package visit slots start 'planned', not 'linked', until
    // each is individually scheduled later), so this is the one case
    // consent_required is enqueued with serviceVisitId=null. Idempotent via
    // customer_consents' own unique constraint.
    if (schedulingRepo && consentRepo) {
      await enqueueConsentRequest(consentRepo, schedulingRepo, { customerId: bookingOrder.customerId, serviceVisitId: null }).catch(() => {});
    }
  }
}

async function handlePaymentSessionCompleted(
  stripe: Stripe,
  repo: BookingRepository,
  session: Stripe.Checkout.Session,
  bookingOrderId: string,
  schedulingRepo?: SchedulingRepository,
  consentRepo?: ConsentRepository,
  paymentGateway?: VisitPaymentGateway,
  agreedQuoteInvitationRepo?: AgreedQuoteInvitationRepository
): Promise<void> {
  if (session.payment_status !== "paid") {
    // Delayed/async payment method still settling — do not activate yet.
    // checkout.session.async_payment_succeeded / _failed resolves this.
    await repo.updatePaymentAttemptBySessionId(session.id, { status: "processing" });
    return;
  }
  await finalizeVerifiedPayment(stripe, repo, session, bookingOrderId, schedulingRepo, consentRepo, paymentGateway, agreedQuoteInvitationRepo);
}

/**
 * Dispatches a verified Stripe webhook event to the correct fulfillment
 * path. Called only after claimWebhookEvent has confirmed this delivery
 * needs (re)processing — see the route handler. Throws on unexpected
 * failure so the caller can mark the ledger row 'failed' and return a 5xx,
 * letting Stripe's own retry schedule redeliver the event; never writes to
 * quote_requests (booking_orders/payment_attempts/prepaid_packages are
 * this milestone's source of truth).
 */
export async function processStripeWebhookEvent(
  stripe: Stripe,
  repo: BookingRepository,
  event: Stripe.Event,
  schedulingRepo?: SchedulingRepository,
  consentRepo?: ConsentRepository,
  paymentGateway?: VisitPaymentGateway,
  paymentMode: PaymentMode = resolvePaymentMode(),
  agreedQuoteInvitationRepo?: AgreedQuoteInvitationRepository
): Promise<void> {
  // Checked once, before any dispatch — see webhook-fulfillment-guard.ts.
  // A denied decision is a safe no-op: the caller (route.ts) already
  // recorded this verified event in the audit ledger (full payload,
  // including event.livemode) and will still mark it 'processed' — the
  // cleanest state this ledger's existing received/processing/processed/
  // failed machine supports for "seen, deliberately not acted on," and the
  // only one that both returns success to Stripe (no retry storm over a
  // decision we will never revisit) and permanently forbids that exact
  // event id from later reaching fulfillment on any redelivery, including
  // one arriving after PAYMENT_MODE changes (claimWebhookEvent only ever
  // reprocesses a 'received' or 'failed' row, never 'processed'). The
  // warning below is an operational log only, not a ledger column change,
  // so an operator can see WHY a given delivery was skipped in real time.
  const fulfillmentDecision = resolveWebhookFulfillmentDecision(paymentMode, event);
  if (!fulfillmentDecision.allowed) {
    console.warn(
      `[stripe-webhook] skipped fulfillment for ${event.type} (eventId=${event.id}, livemode=${event.livemode}, PAYMENT_MODE=${paymentMode}): ${fulfillmentDecision.reason}`
    );
    return;
  }

  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object;

      if (session.mode === "setup" && session.metadata?.purpose === "update_payment_method") {
        await handlePaymentMethodUpdateSetupCompleted(stripe, repo, session);
        return;
      }

      const bookingOrderId = bookingOrderIdFromSession(session);
      if (!bookingOrderId) return;

      if (session.mode === "setup") {
        await handleSetupSessionCompleted(stripe, repo, session, bookingOrderId, schedulingRepo, consentRepo, agreedQuoteInvitationRepo);
      } else if (session.mode === "payment") {
        await handlePaymentSessionCompleted(stripe, repo, session, bookingOrderId, schedulingRepo, consentRepo, paymentGateway, agreedQuoteInvitationRepo);
      }
      return;
    }

    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object;
      const bookingOrderId = bookingOrderIdFromSession(session);
      if (!bookingOrderId || session.payment_status !== "paid") return;
      await finalizeVerifiedPayment(stripe, repo, session, bookingOrderId, schedulingRepo, consentRepo, paymentGateway, agreedQuoteInvitationRepo);
      return;
    }

    case "checkout.session.async_payment_failed": {
      const session = event.data.object;
      await repo.updatePaymentAttemptBySessionId(session.id, { status: "failed" });
      return;
    }

    case "checkout.session.expired": {
      const session = event.data.object;
      await repo.updatePaymentAttemptBySessionId(session.id, { status: "expired" });
      return;
    }

    case "payment_intent.processing":
    case "payment_intent.requires_action":
    case "payment_intent.payment_failed":
    case "payment_intent.succeeded": {
      if (!schedulingRepo || !paymentGateway) return;
      const intent = event.data.object;
      const statusByEventType = {
        "payment_intent.processing": "processing",
        "payment_intent.requires_action": "requires_action",
        "payment_intent.payment_failed": "payment_failed",
        "payment_intent.succeeded": "paid",
      } as const;
      await reconcileVisitPayment(schedulingRepo, paymentGateway, {
        stripePaymentIntentId: intent.id,
        status: statusByEventType[event.type],
        failureCode: intent.last_payment_error?.code ?? null,
        failureMessage: intent.last_payment_error?.message ?? null,
      });
      return;
    }

    case "payment_intent.canceled": {
      // A canceled PaymentIntent is, from the collections/scheduling
      // perspective, indistinguishable from any other "this attempt did
      // not result in payment" outcome — reuses the existing
      // payment_failed status (distinguished via failureCode/failureMessage)
      // rather than inventing a new DB status. Reconciliation's own
      // transition guard (payment-status-transitions.ts) still applies, so
      // a cancellation event arriving after the intent already succeeded/
      // refunded elsewhere is safely ignored, never a regression.
      if (!schedulingRepo || !paymentGateway) return;
      const intent = event.data.object;
      await reconcileVisitPayment(schedulingRepo, paymentGateway, {
        stripePaymentIntentId: intent.id,
        status: "payment_failed",
        failureCode: intent.cancellation_reason ?? "canceled",
        failureMessage: "Payment was canceled.",
      });
      return;
    }

    case "charge.refunded": {
      if (!schedulingRepo) return;
      const charge = event.data.object;
      const paymentIntentId = intentIdOf(charge.payment_intent as string | { id: string } | null);
      if (!paymentIntentId) return;
      await reconcileVisitPaymentRefund(schedulingRepo, {
        stripePaymentIntentId: paymentIntentId,
        refundedAmountCents: charge.amount_refunded,
        chargeAmountCents: charge.amount,
      });
      return;
    }

    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      if (!schedulingRepo) return;
      const dispute = event.data.object;
      const chargeId = intentIdOf(dispute.charge as string | { id: string } | null);
      if (!chargeId) return;
      await schedulingRepo.upsertStripeDisputeEvent({
        stripeDisputeId: dispute.id,
        stripeChargeId: chargeId,
        stripePaymentIntentId: intentIdOf(dispute.payment_intent as string | { id: string } | null),
        amount: dispute.amount / 100,
        currency: dispute.currency,
        disputeStatus: dispute.status,
        reason: dispute.reason ?? null,
        stripeCreatedAt: new Date(dispute.created * 1000),
        stripeEventId: event.id,
        stripeEventCreatedAt: new Date(event.created * 1000),
        // Authoritative per Stripe's own event semantics (see
        // ChargeDisputeClosedEvent's doc comment: "Occurs when a dispute is
        // closed and the dispute status changes to lost, warning_closed, or
        // won") — the event TYPE determines closure, not a locally
        // re-derived guess at which status strings mean "closed".
        isClosed: event.type === "charge.dispute.closed",
      });
      if (event.type === "charge.dispute.closed" && dispute.status === "lost") {
        const paymentIntentId = intentIdOf(dispute.payment_intent as string | { id: string } | null);
        if (paymentIntentId) {
          const payment = await schedulingRepo.findServiceVisitPaymentByStripePaymentIntentId(paymentIntentId);
          if (payment) await onQualifyingPaymentReversed(payment.serviceVisitId);
        }
      }
      return;
    }

    default:
      // Explicit no-op — this event type carries no domain action for
      // this milestone. Still marked 'processed' by the caller so it
      // isn't reprocessed on redelivery.
      return;
  }
}
