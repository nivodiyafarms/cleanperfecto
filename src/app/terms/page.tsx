import type { Metadata } from "next";
import Link from "next/link";
import { LegalDocument, LegalSection } from "@/components/legal/LegalDocument";
import {
  CANCELLATION_POLICY_TIERS,
  COMBINED_CONSENT_CHECKBOX_COPY,
  NO_ACCESS_FEE_REPLACEMENT_NOTE,
  PREPAID_PACKAGE_CANCELLATION_NOTE,
  PAY_AFTER_SERVICE_AUTHORIZATION_COPY,
  PAY_AFTER_SERVICE_CHECKBOX_COPY,
  PREPAID_PAYMENT_AUTHORIZATION_COPY,
  SAVED_PAYMENT_AUTHORIZATION_COPY,
} from "@/lib/booking/cancellation-policy";
import { SERVICE_CONSENT_TEMPLATE } from "@/lib/legal/service-consent-template";
import { MINIMUM_SERVICE_TOTAL } from "@/lib/pricing/config";
import { REFERRAL_TERMS_ITEMS } from "@/lib/referrals/copy";
import { SITE_CONTACT } from "@/lib/site-contact";

export const metadata: Metadata = {
  title: "Terms of Service — CleanPerfecto",
  description: "CleanPerfecto service agreement, cancellation and rescheduling fees, and how your confirmed quote sets the price.",
};

export default function TermsPage() {
  return (
    <LegalDocument
      title="Terms of Service"
      description="These are the service terms for a CleanPerfecto cleaning. You accept them when you book, or in your account. Last updated November 1, 2026."
    >
      <LegalSection id="agreement" title={SERVICE_CONSENT_TEMPLATE.title}>
        <p>The agreement you accept is kept with your booking.</p>
        <div className="whitespace-pre-wrap rounded-2xl bg-background-alt p-4 text-sm leading-relaxed text-foreground sm:p-5 sm:text-base">
          {SERVICE_CONSENT_TEMPLATE.bodyText}
        </div>
      </LegalSection>

      <LegalSection id="acceptance" title="How you accept">
        <p>During booking, one checkbox covers the service agreement, the cancellation and rescheduling policy, and the payment terms for that booking. For a pay-per-cleaning booking:</p>
        <p className="rounded-2xl bg-background-alt p-4 text-sm leading-relaxed sm:text-base">{PAY_AFTER_SERVICE_CHECKBOX_COPY}</p>
        <p>For a prepaid package:</p>
        <p className="rounded-2xl bg-background-alt p-4 text-sm leading-relaxed sm:text-base">{COMBINED_CONSENT_CHECKBOX_COPY}</p>
        <p>You can also accept the service agreement in your account by typing your legal name.</p>
      </LegalSection>

      <LegalSection id="cancellation" title="Cancellation and rescheduling">
        <p>The fee depends on when you cancel or reschedule.</p>
        <dl className="space-y-3">
          {CANCELLATION_POLICY_TIERS.map((tier) => (
            <div key={tier.window} className="rounded-2xl bg-background-alt px-4 py-3">
              <dt className="font-medium text-foreground">{tier.window}</dt>
              <dd className="mt-1 text-muted">{tier.fee}</dd>
            </div>
          ))}
        </dl>
        <p>{NO_ACCESS_FEE_REPLACEMENT_NOTE}</p>
        <p>{PREPAID_PACKAGE_CANCELLATION_NOTE}</p>
      </LegalSection>

      <LegalSection id="payment-authorization" title="Payment authorization">
        <p>Pay per cleaning — book now, pay after your cleaning:</p>
        <p className="whitespace-pre-wrap rounded-2xl bg-background-alt p-4 text-sm leading-relaxed sm:text-base">{PAY_AFTER_SERVICE_AUTHORIZATION_COPY}</p>
        <p>
          Saving a card is optional. If you choose to save a card for future payments, this is the authorization that applies to the saved card:
        </p>
        <p className="whitespace-pre-wrap rounded-2xl bg-background-alt p-4 text-sm leading-relaxed sm:text-base">{SAVED_PAYMENT_AUTHORIZATION_COPY}</p>
        <p>
          To pay online after your cleaning, a card is saved at that time so the payment can be completed securely. You can also pay by cash or Zelle, and no card is saved for
          those payments.
        </p>
        <p>Prepaid package:</p>
        <p className="whitespace-pre-wrap rounded-2xl bg-background-alt p-4 text-sm leading-relaxed sm:text-base">{PREPAID_PAYMENT_AUTHORIZATION_COPY}</p>
      </LegalSection>

      <LegalSection id="pricing" title="Price">
        <p>
          Starting prices are estimates. Final pricing depends on property size, condition, cleaning type, requested scope, add-ons, and service frequency. Your final rate will be
          confirmed before service.
        </p>
        <p>A ${MINIMUM_SERVICE_TOTAL} minimum service total applies. When an offer says “up to,” that minimum can reduce the discount on a smaller job.</p>
        <p>
          Any first-cleaning offer, recurring savings, or prepaid-package savings that apply are the ones shown on your quote when you book. Your confirmed quote is the price for
          that service. An add-on shown as “starting at,” and any price range on a quote, is an estimate until that rate is confirmed. A fixed rate is available after your first
          service. Restaurant and office quotes are confirmed with us before service.
        </p>
      </LegalSection>

      <LegalSection id="first-cleaning-offer" title="First-cleaning offer">
        <p>
          First-cleaning offers apply to new customers only — customers who have not previously received a completed cleaning service from CleanPerfecto (by email, phone, or service
          address).
        </p>
        <p>
          Previously issued quotes retain their original stated terms. Never silently replace a valid earlier quote with a later promotion. First-cleaning offers do not stack with
          prepaid-package pricing — they are separate discount programs. Referral rewards are a separate program and may apply alongside first-cleaning offers where stated. Discount
          applies to eligible cleaning charges and excludes add-ons.
        </p>
        <p>
          Through November 30, 2026: up to 25% off your first cleaning for eligible quotes issued during that period. Applies to Standard, Deep, and Move-In/Move-Out cleaning types.
          Those quotes keep their stated terms if booked later, including after November 30, as long as the customer remains eligible.
        </p>
        <p>
          December 1, 2026 through December 31, 2026: up to 20% off your first cleaning. Applies to Standard, Deep, and Move-In/Move-Out cleaning types. For new customers who start an
          eligible checkout by December 31, 2026, 11:59 PM Central Time and complete that checkout within 30 minutes. The cleaning may take place later, subject to availability. Cannot
          combine with other offers.
        </p>
        <p>
          Starting January 1, 2027: New Year offer — up to 15% off your first cleaning for new customers, until
          CleanPerfecto ends the offer. Applies to Standard, Deep, and Move-In/Move-Out cleaning types. A $99
          minimum service total applies. Discount applies to eligible cleaning charges and excludes add-ons.
          Cannot combine with other offers. If this offer ends before you book, an unpaid quote that used it
          needs a refreshed quote, which you review and accept before payment.
        </p>
      </LegalSection>

      <LegalSection id="referral-rewards" title="Referral rewards">
        <ul className="list-disc space-y-3 pl-5">
          {REFERRAL_TERMS_ITEMS.map((item) => (
            <li key={item.label}>
              <strong className="font-semibold">{item.label}:</strong> {item.body}
            </li>
          ))}
        </ul>
      </LegalSection>

      <LegalSection id="make-it-right" title="24-Hour Make-It-Right Promise">
        <p>We return for missed areas included in the agreed scope.</p>
      </LegalSection>

      <LegalSection id="questions" title="Questions">
        <p>
          Questions about a booking can go to{" "}
          <a className="font-medium text-secondary underline-offset-2 hover:underline" href={SITE_CONTACT.emailHref}>
            {SITE_CONTACT.email}
          </a>{" "}
          or{" "}
          <a className="font-medium text-secondary underline-offset-2 hover:underline" href={SITE_CONTACT.phoneHref}>
            {SITE_CONTACT.phoneDisplay}
          </a>. How we handle personal information is in the{" "}
          <Link href="/privacy" className="font-medium text-secondary underline-offset-2 hover:underline">
            Privacy Policy
          </Link>.
        </p>
      </LegalSection>
    </LegalDocument>
  );
}
