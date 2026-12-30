import type { Metadata } from "next";
import Link from "next/link";
import { buildAchPackageOptions } from "@/lib/booking/ach-package-options";
import { buildBookingPricingOptions } from "@/lib/booking/build-booking-pricing-options";
import {
  parseCustomizationSelectionParams,
  type CustomizationSelectionSearchParams,
} from "@/lib/booking/customization-selection-params";
import { findResumableCheckoutUrl } from "@/lib/booking/create-checkout-attempt";
import { customerReviewMessage } from "@/lib/booking/payment-review";
import type { BookingRepository } from "@/lib/booking/repository";
import { getStripeClient } from "@/lib/booking/stripe/client";
import { getQuoteForBooking } from "@/lib/booking/get-quote-for-booking";
import { isUnchangedNormalBookingSelection } from "@/lib/booking/resolve-booking-checkout-pricing";
import { resolveQuoteOfferAsOf } from "@/lib/booking/resolve-quote-offer-as-of";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { createSupabaseConsentRepository } from "@/lib/consent/consent-repository";
import { checkFirstCleaningEligibility } from "@/lib/instant-quote/first-cleaning-eligibility";
import { canCreateStripeCharge, canCreateStripeSetup } from "@/lib/config/payment-capabilities";
import { SITE_CONTACT } from "@/lib/site-contact";
import BookingPaymentClient from "@/components/booking/BookingPaymentClient";
import { extrasSelectionFromSnapshotInput, hasExplicitCustomizationParams } from "@/components/quote-wizard/extras-selection";
import GlassPanel from "@/components/ui/GlassPanel";
import QuoteProgressStepper from "@/components/quote-wizard/QuoteProgressStepper";

export const metadata: Metadata = {
  title: "Booking & Payment — CleanPerfecto",
  description: "Secure your CleanPerfecto booking or purchase a 6+ cleaning prepaid package.",
};

/** An already-authorized checkout for this quote that is still open, if any. */
async function findOpenCheckout(repo: BookingRepository, quoteId: string): Promise<string | null> {
  try {
    for (const attempt of await repo.listOpenPaymentAttemptsForQuote(quoteId)) {
      if (!(attempt.mode === "payment" ? canCreateStripeCharge() : canCreateStripeSetup())) continue;
      const order = await repo.findBookingOrderById(attempt.bookingOrderId);
      const url = order && (await findResumableCheckoutUrl(repo, getStripeClient(), order, [attempt]));
      if (url) return url;
    }
  } catch (error) {
    console.error("[booking] could not look up an open checkout:", error);
  }
  return null;
}

function ReviewMessage({ message }: { message: string }) {
  return (
    <div className="mx-auto max-w-2xl px-6 py-16 sm:py-20 lg:px-8">
      <GlassPanel className="p-8 text-center">
        <h1 className="text-xl font-semibold text-foreground">We&apos;re reviewing your booking</h1>
        <p className="mt-3 text-muted">{message}</p>
        <p className="mt-3 text-muted">
          Questions? Contact CleanPerfecto at{" "}
          <a href={SITE_CONTACT.phoneHref} className="font-medium text-secondary underline underline-offset-2">
            {SITE_CONTACT.phoneDisplay}
          </a>
          .
        </p>
      </GlassPanel>
    </div>
  );
}

function NotBookableMessage({ reason, resumeUrl }: { reason: string; resumeUrl?: string | null }) {
  const isOfferRefresh =
    reason === "offer_refresh_required" || reason === "invalid_offer_clock";
  const heading = isOfferRefresh ? "Please request a refreshed quote" : "Booking not available yet";
  const message =
    reason === "not_found"
      ? "We couldn't find that quote."
      : reason === "manual_review"
        ? "This quote needs a quick manual review before it can be booked instantly."
        : reason === "offer_refresh_required"
          ? "This promotional offer is no longer available for booking. Request a refreshed quote to see current pricing and accept it before payment — we will never surprise-charge a different amount."
          : reason === "invalid_offer_clock"
            ? "We couldn't verify this quote's original offer terms. Please request a refreshed quote."
            : "We need to confirm a few details before this quote can be booked online.";

  return (
    <div className="mx-auto max-w-2xl px-6 py-16 sm:py-20 lg:px-8">
      <GlassPanel className="p-8 text-center">
        <h1 className="text-xl font-semibold text-foreground">{heading}</h1>
        {resumeUrl ? (
          <>
            <p className="mt-3 text-muted">
              This promotional offer has ended for new bookings, but the checkout you already started is still open. You can finish it before it expires.
            </p>
            <a
              href={resumeUrl}
              className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
            >
              Continue your checkout
            </a>
          </>
        ) : (
          <p className="mt-3 text-muted">{message}</p>
        )}
        <p className="mt-3 text-muted">
          Please contact CleanPerfecto at{" "}
          <a href={SITE_CONTACT.phoneHref} className="font-medium text-secondary underline underline-offset-2">
            {SITE_CONTACT.phoneDisplay}
          </a>{" "}
          and we&apos;ll take care of it.
        </p>
        <Link
          href="/quote"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
        >
          {isOfferRefresh ? "Request a refreshed quote" : "Start a new quote"}
        </Link>
      </GlassPanel>
    </div>
  );
}

interface BookingPageProps {
  params: Promise<{ quoteId: string }>;
  searchParams: Promise<CustomizationSelectionSearchParams>;
}

function InvalidCustomizationMessage({ errors }: { errors: string[] }) {
  return (
    <div className="mx-auto max-w-2xl px-6 py-16 sm:py-20 lg:px-8">
      <GlassPanel className="p-8 text-center">
        <h1 className="text-xl font-semibold text-foreground">Booking link needs a refresh</h1>
        <p className="mt-3 text-muted">
          One or more optional extras on this booking link are invalid and were not silently ignored.
        </p>
        <ul className="mt-3 list-disc space-y-1 pl-5 text-left text-sm text-muted">
          {errors.map((error) => (
            <li key={error}>{error}</li>
          ))}
        </ul>
        <p className="mt-3 text-muted">
          Please return to your quote, re-select any sofa or window extras, and continue to booking again — or
          contact CleanPerfecto at{" "}
          <a href={SITE_CONTACT.phoneHref} className="font-medium text-secondary underline underline-offset-2">
            {SITE_CONTACT.phoneDisplay}
          </a>
          .
        </p>
        <Link
          href="/quote"
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-full bg-primary px-6 py-3 text-sm font-medium text-foreground transition-colors hover:bg-secondary"
        >
          Start a new quote
        </Link>
      </GlassPanel>
    </div>
  );
}

export default async function QuoteBookingPage({ params, searchParams }: BookingPageProps) {
  const { quoteId } = await params;
  const resolvedSearchParams = await searchParams;
  const parsedSelection = parseCustomizationSelectionParams(resolvedSearchParams);
  if (!parsedSelection.ok) {
    return <InvalidCustomizationMessage errors={parsedSelection.errors} />;
  }
  // The quote lookup happens below; the selection is resolved after it so a
  // booking link WITHOUT any customization params (e.g. reopened from the
  // quote email) books the extras the quote was originally priced with,
  // instead of silently dropping them. A link from the post-estimate
  // customization always carries `extras=1` (or at least one extras param),
  // so an explicit revision — including "removed everything" — is honored.

  const repo = createSupabaseBookingRepository();
  const quoteResult = await getQuoteForBooking(quoteId, repo);

  if (!quoteResult.ok) {
    return <NotBookableMessage reason={quoteResult.reason} />;
  }
  const quote = quoteResult.quote;

  const reviews = await repo.listPaymentReviewsForQuote(quote.quoteId);
  if (reviews.length > 0) {
    return <ReviewMessage message={customerReviewMessage(reviews.some((r) => r.mode === "payment") ? "payment" : "setup")} />;
  }

  const explicitCustomization = hasExplicitCustomizationParams(
    resolvedSearchParams as Record<string, string | string[] | undefined>
  );
  const selection = explicitCustomization
    ? parsedSelection.selection
    : extrasSelectionFromSnapshotInput({ input: quote.baseInput });
  const { addOnIds, specialRooms, movePackageLevel, outdoorSelection, quantifiedAddOns } = selection;

  const eligibility = await checkFirstCleaningEligibility(
    {
      emailNormalized: quote.emailNormalized,
      phoneNormalized: quote.phoneNormalized,
      serviceAddressIdentity: quote.serviceAddressIdentity,
    },
    repo
  );

  // Resolve the locked offer from the saved snapshot. November 25% (and
  // launch 30% when the snapshot stored percent/amounts) keep their terms;
  // December 20% requires booking wall clock inside Dec 1–Jan 1 CT.
  const offerResolved = resolveQuoteOfferAsOf(quote.baseInput, {
    snapshotResult: quote.pricingSnapshotResult,
    quoteCreatedAt: quote.createdAt,
  });
  if (!offerResolved.ok) {
    return (
      <NotBookableMessage
        resumeUrl={offerResolved.reason === "invalid_offer_clock" ? null : await findOpenCheckout(repo, quote.quoteId)}
        reason={
          offerResolved.reason === "invalid_offer_clock"
            ? "invalid_offer_clock"
            : "offer_refresh_required"
        }
      />
    );
  }

  const options = buildBookingPricingOptions({
    baseInput: quote.baseInput,
    firstCleaningEligible: eligibility.eligible,
    addOnIds,
    specialRooms,
    movePackageLevel,
    outdoorSelection,
    quantifiedAddOns,
    asOf: offerResolved.asOf,
    lockedFirstCleaningOfferPercent: offerResolved.lockedOfferPercent,
    savedSnapshotResult: quote.pricingSnapshotResult,
  });
  const achPackageOptions = buildAchPackageOptions(options.packages);

  const defaultSelectionUnchanged = isUnchangedNormalBookingSelection(
    quote.baseInput,
    quote.pricingSnapshotResult,
    {
      frequency: quote.baseInput.frequency,
      addOnIds,
      specialRooms,
      movePackageLevel,
      outdoorSelection,
      quantifiedAddOns,
    },
    eligibility.eligible
  );

  // Resolved server-side, once, at page render — the client never fetches
  // or invents this itself (see acceptConsentClickwrap's version-race
  // guard, which re-validates this exact id at submission time).
  const consentRepo = createSupabaseConsentRepository();
  const activeVersion = await consentRepo.findActiveVersion();

  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-20 lg:px-8">
      <QuoteProgressStepper current={4} />
      <BookingPaymentClient
        quoteId={quoteId}
        defaultFrequency={quote.baseInput.frequency}
        quoteFrequency={quote.baseInput.frequency}
        defaultSelectionUnchanged={defaultSelectionUnchanged}
        selection={selection}
        normalOptions={options.normal}
        futureRecurringOptions={options.futureRecurring}
        packageOptions={options.packages}
        achPackageOptions={achPackageOptions}
        stripeSetupAvailable={canCreateStripeSetup()}
        stripeChargeAvailable={canCreateStripeCharge()}
        initialReferralCode={quote.referralCode ?? (typeof resolvedSearchParams.ref === "string" ? resolvedSearchParams.ref : "")}
        activeConsentVersion={
          activeVersion
            ? {
                id: activeVersion.id,
                versionLabel: activeVersion.versionLabel,
                title: activeVersion.title,
                bodyText: activeVersion.bodyText,
                isLegallyReviewed: activeVersion.isLegallyReviewed,
              }
            : null
        }
      />
    </div>
  );
}
