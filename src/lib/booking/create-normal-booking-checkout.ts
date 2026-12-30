"use server";

import { redirect } from "next/navigation";
import { checkFirstCleaningEligibility } from "@/lib/instant-quote/first-cleaning-eligibility";
import { assertCanCreateStripeSetup } from "@/lib/config/payment-capabilities";
import { RuntimeConfigurationError } from "@/lib/config/runtime-env";
import { SITE_CONTACT } from "@/lib/site-contact";
import { acceptConsentClickwrap } from "@/lib/consent/accept-consent-clickwrap";
import { captureAuditHeaders } from "@/lib/consent/capture-audit-headers";
import { createSupabaseConsentRepository } from "@/lib/consent/consent-repository";
import { ConsentVersionChangedError, InvalidConsentStateError } from "@/lib/consent/errors";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import { CANCELLATION_POLICY_VERSION, PAY_AFTER_SERVICE_AUTHORIZATION_COPY, SAVED_PAYMENT_AUTHORIZATION_COPY, formatCancellationPolicySnapshot } from "./cancellation-policy";
import { fulfillNormalBooking } from "./fulfill-normal-booking";
import { createSupabaseAgreedQuoteInvitationRepository } from "@/lib/instant-quote/supabase-agreed-quote-invitation-repository";
import { createSupabaseConsentRepository as createConsentRepoForFulfillment } from "@/lib/consent/consent-repository";
import { assertNoPaymentReview, getOrCreateCheckoutSessionUrl, resumeCheckoutForRequest } from "./create-checkout-attempt";
import { CheckoutReviewRequiredError } from "./payment-review";
import { getQuoteForBooking } from "./get-quote-for-booking";
import {
  resolveNormalBookingCheckoutPricing,
} from "./resolve-booking-checkout-pricing";
import {
  CheckoutAlreadySettlingError,
  CheckoutExpiredRefreshError,
  CheckoutSessionConflictError,
  firstCleaningOfferCheckoutExpiresAtUnix,
  checkoutOfferRefusalMessage,
  shouldApplyFirstCleaningOfferCheckoutExpiry,
} from "./resolve-quote-offer-as-of";
import { getSiteUrl } from "./site-url";
import { getStripeClient } from "./stripe/client";
import { resolveStripeCustomerId } from "./stripe/customers";
import { createSupabaseBookingRepository } from "./supabase-booking-repository";
import type { ConsentVersionSummary, NormalBookingSelectionInput, NotBookableReason } from "./types";
import { validateNormalBookingSelection } from "./validate-normal-booking-selection";
import { attachReferralFromCheckout, linkReferralAfterBooking } from "@/lib/referrals/resolve-booking-referral";
import {
  validateAddOnIds,
  validateMovePackageLevel,
  validateOutdoorSelection,
  validateQuantifiedAddOns,
  validateSpecialRooms,
} from "./validate-customization-selection";

const GENERIC_ERROR_MESSAGE = `We couldn't start your booking right now. Please try again or contact CleanPerfecto at ${SITE_CONTACT.phoneDisplay}.`;
/** Customer-safe — never repeats internal configuration jargon (PAYMENT_MODE) to the customer. */
const PAYMENT_TEMPORARILY_UNAVAILABLE_MESSAGE = `Online booking is temporarily unavailable. Please contact CleanPerfecto at ${SITE_CONTACT.phoneDisplay} to schedule.`;

class OfferRefreshRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OfferRefreshRequiredError";
  }
}

export type CreateNormalBookingCheckoutResult =
  | { ok: false; stage: "validation"; errors: string[] }
  | { ok: false; stage: "not_bookable"; reason: NotBookableReason }
  | { ok: false; stage: "offer_refresh_required"; message: string }
  | { ok: false; stage: "revised_estimate_acceptance_required"; message: string }
  | { ok: false; stage: "consent_changed"; currentVersion: ConsentVersionSummary }
  | { ok: false; stage: "failed"; message: string };
// ok:true is never returned — success ends in redirect(), which throws
// internally and is handled by the framework, not returned to the caller.

/**
 * Server action for the Normal Cleaning booking path: uses the validated
 * server-saved pricing snapshot for an unchanged quote (preserving dollars,
 * not reconstructing via canonical dates), or a clearly identified revised
 * estimate when scope/eligibility changes — then freezes a booking order and
 * redirects to Stripe Checkout in `setup` mode (payment method only).
 */
export async function createNormalBookingCheckout(raw: NormalBookingSelectionInput): Promise<CreateNormalBookingCheckoutResult> {
  const result = await startCheckout(raw);
  if (result.stage === "offer_refresh_required" && raw.paymentPath !== "pay_after_service") {
    // A retry of the same submission may finish a session authorized before the cutoff.
    const resumableUrl = await resumeCheckoutForRequest(createSupabaseBookingRepository(), getStripeClient, {
      clientRequestId: raw.clientRequestId,
      quoteId: raw.quoteId,
      mode: "setup",
    }).catch(() => null);
    if (resumableUrl) redirect(resumableUrl);
  }
  return result;
}

async function startCheckout(raw: NormalBookingSelectionInput): Promise<CreateNormalBookingCheckoutResult> {
  // Phase 1: the card-less "Book now. Pay after your cleaning." path is the
  // website's primary booking path. It never touches Stripe.
  const payAfterService = raw.paymentPath === "pay_after_service";
  const errors = validateNormalBookingSelection(raw, { requirePaymentMethodSaveAuthorization: !payAfterService });
  if (errors.length > 0) {
    return { ok: false, stage: "validation", errors };
  }

  const repo = createSupabaseBookingRepository();
  const quoteResult = await getQuoteForBooking(raw.quoteId, repo);
  if (!quoteResult.ok) {
    return { ok: false, stage: "not_bookable", reason: quoteResult.reason };
  }
  const quote = quoteResult.quote;

  const addOnIds = validateAddOnIds(raw.addOnIds);
  const specialRooms = validateSpecialRooms(raw.specialRooms);
  const movePackageLevel = validateMovePackageLevel(raw.movePackageLevel);
  const outdoorSelection = validateOutdoorSelection(raw.outdoorSelection);
  const quantifiedValidated = validateQuantifiedAddOns(raw.quantifiedAddOns);
  if (!quantifiedValidated.ok) {
    return { ok: false, stage: "validation", errors: quantifiedValidated.errors };
  }
  const quantifiedAddOns = quantifiedValidated.value;

  let sessionUrl: string;
  try {
    // Before pricing, so a refreshed page or a closed offer still shows the review message.
    await assertNoPaymentReview(repo, quote.quoteId);

    // The original card-save path creates a setup-mode Checkout Session (no
    // charge) — checked before any state mutation below so a disabled
    // PAYMENT_MODE never leaves a half-created booking order behind. The
    // card-less path creates no Stripe session, so it is deliberately NOT
    // gated on Stripe availability (external_only / disabled still allow it).
    if (!payAfterService) {
      assertCanCreateStripeSetup();
    }

    // Wall-clock for audit timestamps + December booking-window enforcement.
    // Unchanged quotes keep validated saved dollars; revised estimates require
    // explicit acceptance (never a silent CANONICAL_AS_OF reprice).
    const bookedAt = new Date();

    const eligibility = await checkFirstCleaningEligibility(
      {
        emailNormalized: quote.emailNormalized,
        phoneNormalized: quote.phoneNormalized,
        serviceAddressIdentity: quote.serviceAddressIdentity,
      },
      repo
    );

    const pricing = resolveNormalBookingCheckoutPricing({
      baseInput: quote.baseInput,
      snapshotResult: quote.pricingSnapshotResult,
      quoteCreatedAt: quote.createdAt,
      firstCleaningEligible: eligibility.eligible,
      bookingNow: bookedAt,
      selection: {
        frequency: raw.frequency,
        addOnIds,
        specialRooms,
        movePackageLevel,
        outdoorSelection,
        quantifiedAddOns,
        revisedEstimateAccepted: raw.revisedEstimateAccepted === true,
      },
    });
    if (!pricing.ok) {
      if (pricing.reason === "revised_estimate_acceptance_required") {
        return { ok: false, stage: "revised_estimate_acceptance_required", message: pricing.message };
      }
      if (pricing.reason === "invalid_offer_clock") {
        return { ok: false, stage: "offer_refresh_required", message: pricing.message };
      }
      return { ok: false, stage: "offer_refresh_required", message: pricing.message };
    }
    const offerResolved = pricing.offerResolved;
    const calculationInput = pricing.calculationInput;
    const result = pricing.result;

    // Required clickwrap acceptance (Service Terms + Cancellation/
    // Rescheduling Policy + Payment Authorization) — recorded before the
    // booking order exists so a version-race rejection never leaves a
    // half-created booking behind. Idempotent: a retried submission with
    // the same clientRequestId simply finds the customer already signed
    // for the active version and returns unchanged.
    const { ipAddress, userAgent } = await captureAuditHeaders();
    // Captured (not discarded) so booking_orders.consent_version_id is
    // always the server-CONFIRMED active version — never the raw,
    // merely-validated client-supplied id — even though the two are
    // guaranteed equal by acceptConsentClickwrap's own check.
    const consentAcceptance = await acceptConsentClickwrap(createSupabaseConsentRepository(), createSupabaseSchedulingRepository(), {
      customerId: quote.customerId,
      presentedConsentVersionId: raw.presentedConsentVersionId,
      ipAddress,
      userAgent,
    });

    const referral = await attachReferralFromCheckout({
      code: raw.referralCode,
      storedCode: quote.referralCode,
      customerId: quote.customerId,
      friendEmail: quote.emailNormalized,
      friendPhone: quote.phoneNormalized,
      householdKey: quote.serviceAddressIdentity,
      friendHasCompletedService: !eligibility.eligible,
      quoteRequestId: quote.quoteId,
      loadPaymentMethodId: async () => (await repo.getCustomerForStripe(quote.customerId))?.stripeDefaultPaymentMethodId ?? null,
    });
    if (!referral.ok) {
      return { ok: false, stage: "validation", errors: [referral.message] };
    }

    const bookingOrder = await repo.insertBookingOrder({
      customerId: quote.customerId,
      quoteRequestId: quote.quoteId,
      clientRequestId: raw.clientRequestId,
      bookingType: "normal",
      cleaningType: quote.cleaningType,
      frequency: raw.frequency,
      visitCount: 1,
      paymentAuthorizationAcceptedAt: bookedAt.toISOString(),
      pricingVersion: result.pricingVersion,
      pricingSnapshot: { input: calculationInput, result },
      // Unchanged quotes: the validated server-saved customer amount.
      // Revised estimates: resolveCustomerBookingPrice on the new result.
      // Never a live catalog reprice of an unchanged quote.
      calculatedTotal: pricing.customerBookingPrice,
      displayRangeLower: result.range?.lower ?? null,
      displayRangeUpper: result.range?.upper ?? null,
      prepaidPackageTotal: null,
      effectivePricePerVisit: null,
      hasStartingAtPricing: result.hasStartingAtPricing,
      manualReviewReasons: result.manualReviewReasons,
      selectedAddOnIds: addOnIds,
      serviceAddressLine1: quote.serviceAddressLine1,
      serviceAddressLine2: quote.serviceAddressLine2,
      serviceCity: quote.serviceCity,
      serviceState: quote.serviceState,
      serviceAddressIdentity: quote.serviceAddressIdentity,
      requestedDate: raw.requestedDate,
      // Legacy enum column, no longer collected — see requestedStartTime.
      requestedTimeWindow: null,
      requestedStartTime: raw.requestedStartTime,
      cancellationPolicyVersion: CANCELLATION_POLICY_VERSION,
      // Frozen verbatim — durable evidence of the EXACT wording shown for
      // this booking's Payment Authorization, not just a version tag. See
      // 20260827090400's migration comment for why this exists alongside
      // cancellationPolicyVersion rather than replacing it.
      paymentAuthorizationTextSnapshot: payAfterService ? PAY_AFTER_SERVICE_AUTHORIZATION_COPY : SAVED_PAYMENT_AUTHORIZATION_COPY,
      // Booking-level evidence closing the last gap: which Service Terms
      // version applied, and the exact cancellation wording shown — both
      // server-derived, never accepted from raw client input.
      consentVersionId: consentAcceptance.consentVersionId,
      cancellationPolicyTextSnapshot: formatCancellationPolicySnapshot(false),
      referralCodeId: referral.referralCodeId,
      referralId: referral.referralId,
      attribution: quote.attribution ?? null,
    });
    await linkReferralAfterBooking(referral.referralId, bookingOrder.id);

    if (payAfterService) {
      // Defense in depth: this action only ever inserts bookingType
      // "normal", but a prepaid package must never be fulfilled without
      // its upfront payment.
      if (bookingOrder.bookingType !== "normal" || calculationInput.isPrepaidPackage) {
        return { ok: false, stage: "failed", message: GENERIC_ERROR_MESSAGE };
      }
      // A retry of an already-fulfilled booking (double click, lost
      // response) must not re-run anything destructive; fulfillment is
      // itself idempotent. A booking that was previously sent to Stripe
      // card setup (awaiting_payment_method) is completed here too.
      // Always re-run: fulfillment is idempotent, and re-running it on an
      // already pending_confirmation booking safely repairs a linked
      // agreed-quote invitation whose completion failed earlier, without
      // creating another visit or re-sending emails.
      if (bookingOrder.status !== "cancelled") {
        const schedulingRepo = createSupabaseSchedulingRepository();
        await fulfillNormalBooking(
          {
            repo,
            schedulingRepo,
            consentRepo: createConsentRepoForFulfillment(),
            agreedQuoteInvitationRepo: createSupabaseAgreedQuoteInvitationRepository(),
          },
          bookingOrder.id,
          { fromStatuses: ["draft", "awaiting_payment_method"] }
        );
      }
      // Relative on purpose: the browser stays on whatever host served the
      // booking page (Preview, production, or localhost). An absolute
      // getSiteUrl() URL would send Preview customers to localhost when
      // NEXT_PUBLIC_SITE_URL is unset there.
      sessionUrl = `/booking/${bookingOrder.id}`;
    } else {
    const stripe = getStripeClient();
    const stripeCustomerId = await resolveStripeCustomerId(
      stripe,
      quote.customerId,
      {
        line1: quote.serviceAddressLine1,
        line2: quote.serviceAddressLine2,
        city: quote.serviceCity,
        state: quote.serviceState,
        zip: quote.baseInput.zip,
      },
      repo
    );

    const siteUrl = getSiteUrl();
    // First-cleaning promo sessions (December 20%, New Year 15%): Stripe
    // expires_at = create-time + 31 minutes (see
    // FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS). Historical launch/standard
    // quotes and non-promo bookings keep Stripe's default session lifetime.
    // Agreed-quote, optional add-card, and Final Total flows are separate
    // and never receive this promo expiry.
    const requirePromoCheckoutTtl = shouldApplyFirstCleaningOfferCheckoutExpiry(
      offerResolved.lockedOfferPercent,
      offerResolved.offerType
    );
    sessionUrl = await getOrCreateCheckoutSessionUrl({
      repo,
      stripe,
      bookingOrderId: bookingOrder.id,
      mode: "setup",
      stripeCustomerId,
      amount: null,
      requirePromoCheckoutTtl,
      // Expires_at is computed inside getOrCreate immediately before Stripe
      // create (after eligibility recheck) — never from the earlier bookedAt.
      resolveExpiresAtUnix: (now) =>
        requirePromoCheckoutTtl ? firstCleaningOfferCheckoutExpiresAtUnix(now) : null,
      successUrl: `${siteUrl}/booking/${bookingOrder.id}`,
      cancelUrl: `${siteUrl}/quote/${quote.quoteId}/booking`,
      // Rechecked immediately before NEW session create; reuse of a still-
      // open pre-cutoff session is allowed until its original expires_at.
      assertStillBookable: (now) => {
        const refusal = checkoutOfferRefusalMessage(quote.baseInput, {
          snapshotResult: quote.pricingSnapshotResult,
          quoteCreatedAt: quote.createdAt,
          bookingNow: now,
        });
        if (refusal) {
          throw new OfferRefreshRequiredError(refusal);
        }
      },
    });

    // Idempotent — a no-op if a prior attempt already made this
    // transition (findActivePaymentAttempt above already reused that
    // attempt's session in that case).
    await repo.updateBookingOrderStatus(bookingOrder.id, "draft", "awaiting_payment_method");
    }
  } catch (error) {
    if (error instanceof CheckoutExpiredRefreshError || error instanceof OfferRefreshRequiredError) {
      return { ok: false, stage: "offer_refresh_required", message: error.message };
    }
    if (error instanceof CheckoutReviewRequiredError || error instanceof CheckoutSessionConflictError || error instanceof CheckoutAlreadySettlingError) {
      return { ok: false, stage: "failed", message: error.message };
    }
    if (error instanceof RuntimeConfigurationError) {
      return { ok: false, stage: "failed", message: PAYMENT_TEMPORARILY_UNAVAILABLE_MESSAGE };
    }
    if (error instanceof ConsentVersionChangedError) {
      const consentRepo = createSupabaseConsentRepository();
      const currentVersion = await consentRepo.findVersionById(error.currentVersionId);
      if (currentVersion) {
        return {
          ok: false,
          stage: "consent_changed",
          currentVersion: {
            id: currentVersion.id,
            versionLabel: currentVersion.versionLabel,
            title: currentVersion.title,
            bodyText: currentVersion.bodyText,
            isLegallyReviewed: currentVersion.isLegallyReviewed,
          },
        };
      }
      return { ok: false, stage: "failed", message: GENERIC_ERROR_MESSAGE };
    }
    if (error instanceof InvalidConsentStateError) {
      return { ok: false, stage: "failed", message: GENERIC_ERROR_MESSAGE };
    }
    return { ok: false, stage: "failed", message: GENERIC_ERROR_MESSAGE };
  }

  redirect(sessionUrl);
}
