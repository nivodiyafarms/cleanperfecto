"use server";

import { redirect } from "next/navigation";
import { checkFirstCleaningEligibility } from "@/lib/instant-quote/first-cleaning-eligibility";
import { assertCanCreateStripeCharge } from "@/lib/config/payment-capabilities";
import { RuntimeConfigurationError } from "@/lib/config/runtime-env";
import { SITE_CONTACT } from "@/lib/site-contact";
import { acceptConsentClickwrap } from "@/lib/consent/accept-consent-clickwrap";
import { captureAuditHeaders } from "@/lib/consent/capture-audit-headers";
import { createSupabaseConsentRepository } from "@/lib/consent/consent-repository";
import { ConsentVersionChangedError, InvalidConsentStateError } from "@/lib/consent/errors";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";
import { applyAchIncentive } from "./ach-incentive";
import { CANCELLATION_POLICY_VERSION, PREPAID_PAYMENT_AUTHORIZATION_COPY, formatCancellationPolicySnapshot } from "./cancellation-policy";
import { assertNoPaymentReview, getOrCreateCheckoutSessionUrl, resumeCheckoutForRequest } from "./create-checkout-attempt";
import { CheckoutReviewRequiredError } from "./payment-review";
import { getQuoteForBooking } from "./get-quote-for-booking";
import { PREPAID_FREQUENCY_LABELS } from "./labels";
import { resolvePrepaidBookingCheckoutPricing } from "./resolve-booking-checkout-pricing";
import {
  CheckoutAlreadySettlingError,
  CheckoutExpiredRefreshError,
  CheckoutSessionConflictError,
  firstCleaningOfferCheckoutExpiresAtUnix,
  checkoutOfferRefusalMessage,
  shouldApplyFirstCleaningOfferCheckoutExpiry,
} from "./resolve-quote-offer-as-of";
import { getSiteUrl } from "./site-url";
import { attachReferralFromCheckout, linkReferralAfterBooking } from "@/lib/referrals/resolve-booking-referral";
import { getStripeClient } from "./stripe/client";
import { resolveStripeCustomerId } from "./stripe/customers";
import { createSupabaseBookingRepository } from "./supabase-booking-repository";
import type { ConsentVersionSummary, NotBookableReason, PrepaidBookingSelectionInput } from "./types";
import { validatePrepaidBookingSelection } from "./validate-prepaid-booking-selection";

class OfferRefreshRequiredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OfferRefreshRequiredError";
  }
}

const PREPAID_VISIT_COUNT = 6;

const GENERIC_ERROR_MESSAGE = `We couldn't start your package purchase right now. Please try again or contact CleanPerfecto at ${SITE_CONTACT.phoneDisplay}.`;
/** Customer-safe — never repeats internal configuration jargon (PAYMENT_MODE) to the customer. */
const PAYMENT_TEMPORARILY_UNAVAILABLE_MESSAGE = `Online prepaid package purchases are temporarily unavailable. Please contact CleanPerfecto at ${SITE_CONTACT.phoneDisplay}.`;

export type CreatePrepaidPackageCheckoutResult =
  | { ok: false; stage: "validation"; errors: string[] }
  | { ok: false; stage: "not_bookable"; reason: NotBookableReason }
  | { ok: false; stage: "manual_review_required" }
  | { ok: false; stage: "offer_refresh_required"; message: string }
  | { ok: false; stage: "revised_estimate_acceptance_required"; message: string }
  | { ok: false; stage: "outdoor_extras_not_available"; message: string }
  | { ok: false; stage: "consent_changed"; currentVersion: ConsentVersionSummary }
  | { ok: false; stage: "failed"; message: string };
// ok:true is never returned — success ends in redirect().

/**
 * Server action for the 6+ Cleaning Prepaid Package path: always a revised
 * estimate vs the one-visit quote (requires acceptance), freezes a booking
 * order, and redirects to Stripe Checkout in `payment` mode. First-cleaning
 * promo sessions (December 20%, New Year 15%) use expires_at = create-time
 * + 31 minutes (see FIRST_CLEANING_OFFER_CHECKOUT_TTL_SECONDS). Prepaid
 * package discounts are unchanged — only Checkout Session lifetime is gated.
 */
export async function createPrepaidPackageCheckout(raw: PrepaidBookingSelectionInput): Promise<CreatePrepaidPackageCheckoutResult> {
  const result = await startCheckout(raw);
  if (result.stage === "offer_refresh_required") {
    // A retry of the same submission may finish a session authorized before the cutoff.
    const resumableUrl = await resumeCheckoutForRequest(createSupabaseBookingRepository(), getStripeClient, {
      clientRequestId: raw.clientRequestId,
      quoteId: raw.quoteId,
      mode: "payment", paymentMethodType: raw.paymentMethod,
    }).catch(() => null);
    if (resumableUrl) redirect(resumableUrl);
  }
  return result;
}

async function startCheckout(raw: PrepaidBookingSelectionInput): Promise<CreatePrepaidPackageCheckoutResult> {
  const errors = validatePrepaidBookingSelection(raw);
  if (errors.length > 0) {
    return { ok: false, stage: "validation", errors };
  }

  const repo = createSupabaseBookingRepository();
  const quoteResult = await getQuoteForBooking(raw.quoteId, repo);
  if (!quoteResult.ok) {
    return { ok: false, stage: "not_bookable", reason: quoteResult.reason };
  }
  const quote = quoteResult.quote;

  let sessionUrl: string;
  try {
    // A prepaid package purchase is a real payment-mode Checkout Session —
    // checked before any state mutation below.
    await assertNoPaymentReview(repo, quote.quoteId);
    assertCanCreateStripeCharge();

    // Prepaid is always a revised estimate vs the one-visit quote snapshot.
    // First-cleaning offer windows still gate new promo sessions; promo
    // sessions get expires_at = creation + 31 minutes.
    const bookedAt = new Date();

    const eligibility = await checkFirstCleaningEligibility(
      {
        emailNormalized: quote.emailNormalized,
        phoneNormalized: quote.phoneNormalized,
        serviceAddressIdentity: quote.serviceAddressIdentity,
      },
      repo
    );

    const pricing = resolvePrepaidBookingCheckoutPricing({
      baseInput: quote.baseInput,
      snapshotResult: quote.pricingSnapshotResult,
      quoteCreatedAt: quote.createdAt,
      frequency: raw.frequency,
      firstCleaningEligible: eligibility.eligible,
      revisedEstimateAccepted: raw.revisedEstimateAccepted === true,
      bookingNow: bookedAt,
      visitCount: PREPAID_VISIT_COUNT,
    });
    if (!pricing.ok) {
      if (pricing.reason === "revised_estimate_acceptance_required") {
        return { ok: false, stage: "revised_estimate_acceptance_required", message: pricing.message };
      }
      if (pricing.reason === "outdoor_extras_not_available_on_prepaid") {
        return { ok: false, stage: "outdoor_extras_not_available", message: pricing.message };
      }
      return { ok: false, stage: "offer_refresh_required", message: pricing.message };
    }
    const offerResolved = pricing.offerResolved;
    const calculationInput = pricing.calculationInput;
    const result = pricing.result;

    if (result.manualReviewRequired || result.prepaidPackageTotal === null || result.effectivePricePerVisit === null) {
      return { ok: false, stage: "manual_review_required" };
    }
    const prepaidPackageTotal = result.prepaidPackageTotal;

    // Required clickwrap acceptance — same architecture as the normal
    // booking path, worded for the prepaid payment model (see
    // PREPAID_PAYMENT_AUTHORIZATION_COPY). Recorded before the booking
    // order exists so a version-race rejection never leaves a
    // half-created booking behind.
    const { ipAddress, userAgent } = await captureAuditHeaders();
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
      bookingType: "prepaid_package",
      cleaningType: quote.cleaningType,
      frequency: raw.frequency,
      visitCount: PREPAID_VISIT_COUNT,
      // Now populated (previously null): a prepaid purchase also requires
      // the same combined clickwrap checkbox, so this timestamp
      // legitimately represents that same combined-acceptance instant
      // here too — see 20260827090500's updated column comment. The DB
      // constraint (booking_orders_payment_authorization_required_for_normal)
      // only requires this to be non-null for a normal booking; it never
      // forbade a prepaid row from also carrying a real value.
      paymentAuthorizationAcceptedAt: bookedAt.toISOString(),
      pricingVersion: result.pricingVersion,
      pricingSnapshot: { input: calculationInput, result },
      calculatedTotal: result.calculatedTotal,
      displayRangeLower: result.range?.lower ?? null,
      displayRangeUpper: result.range?.upper ?? null,
      prepaidPackageTotal: result.prepaidPackageTotal,
      effectivePricePerVisit: result.effectivePricePerVisit,
      hasStartingAtPricing: result.hasStartingAtPricing,
      manualReviewReasons: result.manualReviewReasons,
      selectedAddOnIds: [],
      serviceAddressLine1: quote.serviceAddressLine1,
      serviceAddressLine2: quote.serviceAddressLine2,
      serviceCity: quote.serviceCity,
      serviceState: quote.serviceState,
      serviceAddressIdentity: quote.serviceAddressIdentity,
      requestedDate: null,
      requestedTimeWindow: null,
      requestedStartTime: null,
      // Still no saved-payment-method authorization checkbox for a prepaid
      // purchase — the Stripe Checkout payment itself is that
      // authorization. The disclosed cancellation/rescheduling/no-access
      // fee schedule now IS accepted here too (via the required consent
      // checkbox above), so its version is recorded like a normal booking.
      cancellationPolicyVersion: CANCELLATION_POLICY_VERSION,
      // Frozen verbatim — durable evidence of the EXACT prepaid-specific
      // Payment Authorization wording shown for this booking. See
      // 20260827090400's migration comment.
      paymentAuthorizationTextSnapshot: PREPAID_PAYMENT_AUTHORIZATION_COPY,
      consentVersionId: consentAcceptance.consentVersionId,
      cancellationPolicyTextSnapshot: formatCancellationPolicySnapshot(true),
      referralCodeId: referral.referralCodeId,
      referralId: referral.referralId,
      attribution: quote.attribution ?? null,
    });
    await linkReferralAfterBooking(referral.referralId, bookingOrder.id);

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
    // The trusted, already-10%-discounted card subtotal from the pricing
    // engine — never recomputed. The ACH incentive (a payment-method
    // incentive, not a pricing-engine rule — see ach-incentive.ts) is
    // layered on top of this exact number only when the customer chose
    // ACH; card pays this amount unchanged.
    const cardSubtotal = prepaidPackageTotal;
    const productName = `${PREPAID_FREQUENCY_LABELS[raw.frequency]} 6-Cleaning Prepaid Package`;
    const isAch = raw.paymentMethod === "us_bank_account";
    const achIncentive = isAch ? applyAchIncentive(cardSubtotal) : null;
    const chargedSubtotal = achIncentive ? achIncentive.achSubtotal : cardSubtotal;
    // Conservative promo-quote expiry for prepaid Checkout only — package
    // discount math (prepaid_package / ACH incentive) is unchanged.
    const requirePromoCheckoutTtl = shouldApplyFirstCleaningOfferCheckoutExpiry(
      offerResolved.lockedOfferPercent,
      offerResolved.offerType
    );

    sessionUrl = await getOrCreateCheckoutSessionUrl({
      repo,
      stripe,
      bookingOrderId: bookingOrder.id,
      mode: "payment",
      stripeCustomerId,
      amount: chargedSubtotal,
      paymentMethodType: raw.paymentMethod,
      packageSubtotalBeforeAchIncentive: achIncentive ? cardSubtotal : null,
      achSavingsAmount: achIncentive ? achIncentive.achSavingsAmount : null,
      requirePromoCheckoutTtl,
      resolveExpiresAtUnix: (now) =>
        requirePromoCheckoutTtl ? firstCleaningOfferCheckoutExpiresAtUnix(now) : null,
      productName,
      successUrl: `${siteUrl}/booking/${bookingOrder.id}`,
      cancelUrl: `${siteUrl}/quote/${quote.quoteId}/booking`,
      // Rechecked immediately before NEW session create; reuse of an open
      // pre-cutoff session is allowed until its original expires_at.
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

    await repo.updateBookingOrderStatus(bookingOrder.id, "draft", "awaiting_payment");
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
