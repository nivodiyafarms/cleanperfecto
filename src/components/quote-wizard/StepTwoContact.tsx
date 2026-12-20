"use client";

import { useEffect } from "react";
import Link from "next/link";
import {
  BOOKING_REFERRAL_HEADLINE,
  CONTINUE_WITHOUT_REFERRAL_LABEL,
  REFERRAL_CODE_APPLIED_MESSAGE,
  REFERRAL_CODE_CHECK_FAILED_MESSAGE,
  REFERRAL_CODE_INACTIVE_MESSAGE,
  REFERRAL_TERMS_LINK,
  referralCodeRateLimitedMessage,
} from "@/lib/referrals/copy";
import type { ReferralCodeCheckResult } from "@/lib/referrals/check-referral-code-status";
import { validateStepTwo } from "./step-validation";
import type { WizardFormState } from "./wizard-types";
import { LEAD_SOURCE_OPTIONS } from "./lead-source-options";
import type { LeadSource } from "@/lib/instant-quote/types";

const fieldClass =
  "w-full rounded-xl border border-border bg-white px-4 py-3 text-foreground placeholder:text-muted focus:outline-none focus:ring-2 focus:ring-primary/50";
const labelClass = "mb-2 block text-sm font-medium text-foreground";
const errorClass = "mt-1.5 text-sm text-red-600";

interface StepTwoContactProps {
  formState: WizardFormState;
  onFieldChange: <K extends keyof WizardFormState>(key: K, value: WizardFormState[K]) => void;
  onBack: () => void;
  onSubmit: () => void;
  submitting: boolean;
  showErrors: boolean;
  referralFeedback: ReferralCodeCheckResult | null;
  referralChecking: boolean;
  showContinueWithoutReferral: boolean;
  onReferralBlur: () => void;
  onContinueWithoutReferral: () => void;
  /** Optional, collapsible Optional Extras shown before submission — adds no required step. */
  extrasSlot?: import("react").ReactNode;
}

const FIELD_FOCUS_ORDER = ["firstName", "phone", "email", "addressLine1", "city", "leadSource"] as const;
const FIELD_ID: Record<(typeof FIELD_FOCUS_ORDER)[number], string> = {
  firstName: "wizard-first-name",
  phone: "wizard-phone",
  email: "wizard-email",
  addressLine1: "wizard-address-line1",
  city: "wizard-city",
  leadSource: "wizard-lead-source",
};

export default function StepTwoContact({
  formState,
  onFieldChange,
  onBack,
  onSubmit,
  submitting,
  showErrors,
  referralFeedback,
  referralChecking,
  showContinueWithoutReferral,
  onReferralBlur,
  onContinueWithoutReferral,
  extrasSlot,
}: StepTwoContactProps) {
  const errors = validateStepTwo(formState);

  useEffect(() => {
    if (!showErrors) return;
    const firstInvalid = FIELD_FOCUS_ORDER.find((field) => errors[field]);
    if (firstInvalid) {
      document.getElementById(FIELD_ID[firstInvalid])?.focus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showErrors]);

  const showUnit = formState.propertyType === "apartment" || formState.propertyType === "airbnb";
  const unitRequired = formState.propertyType === "apartment";

  return (
    <div className="mx-auto max-w-2xl">

      <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
        Where should we send your estimate?
      </h1>
      <p className="mt-2 text-sm text-muted">
        Your first-cleaning special will be checked and automatically applied when eligible.
      </p>

      <div className="mt-8 grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor={FIELD_ID.firstName} className={labelClass}>
            First name
          </label>
          <input
            id={FIELD_ID.firstName}
            name="firstName"
            type="text"
            autoComplete="given-name"
            value={formState.firstName}
            onChange={(event) => onFieldChange("firstName", event.target.value)}
            aria-invalid={showErrors && Boolean(errors.firstName) ? true : undefined}
            className={fieldClass}
          />
          {showErrors && errors.firstName && <p className={errorClass}>{errors.firstName}</p>}
        </div>

        <div>
          <label htmlFor={FIELD_ID.phone} className={labelClass}>
            Phone
          </label>
          <input
            id={FIELD_ID.phone}
            name="phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={formState.phone}
            onChange={(event) => onFieldChange("phone", event.target.value)}
            aria-invalid={showErrors && Boolean(errors.phone) ? true : undefined}
            className={fieldClass}
          />
          {showErrors && errors.phone && <p className={errorClass}>{errors.phone}</p>}
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={FIELD_ID.email} className={labelClass}>
            Email <span className="font-normal text-muted">(optional — get a copy of your estimate)</span>
          </label>
          <input
            id={FIELD_ID.email}
            name="email"
            type="email"
            autoComplete="email"
            value={formState.email}
            onChange={(event) => onFieldChange("email", event.target.value)}
            aria-invalid={showErrors && Boolean(errors.email) ? true : undefined}
            className={fieldClass}
          />
          {showErrors && errors.email && <p className={errorClass}>{errors.email}</p>}
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={FIELD_ID.addressLine1} className={labelClass}>
            Service address
          </label>
          <input
            id={FIELD_ID.addressLine1}
            name="address-line1"
            type="text"
            autoComplete="street-address"
            value={formState.addressLine1}
            onChange={(event) => onFieldChange("addressLine1", event.target.value)}
            aria-invalid={showErrors && Boolean(errors.addressLine1) ? true : undefined}
            className={fieldClass}
          />
          {showErrors && errors.addressLine1 && <p className={errorClass}>{errors.addressLine1}</p>}
        </div>

        {showUnit && (
          <div className="sm:col-span-2">
            <label htmlFor="wizard-address-line2" className={labelClass}>
              Unit / Apt {!unitRequired && <span className="font-normal text-muted">(optional)</span>}
            </label>
            <input
              id="wizard-address-line2"
              name="address-line2"
              type="text"
              autoComplete="address-line2"
              value={formState.addressLine2}
              onChange={(event) => onFieldChange("addressLine2", event.target.value)}
              className={fieldClass}
            />
          </div>
        )}

        <div>
          <label htmlFor={FIELD_ID.city} className={labelClass}>
            City
          </label>
          <input
            id={FIELD_ID.city}
            name="city"
            type="text"
            autoComplete="address-level2"
            value={formState.city}
            onChange={(event) => onFieldChange("city", event.target.value)}
            aria-invalid={showErrors && Boolean(errors.city) ? true : undefined}
            className={fieldClass}
          />
          {showErrors && errors.city && <p className={errorClass}>{errors.city}</p>}
        </div>

        <div>
          <label htmlFor="wizard-referral-code" className={labelClass}>
            Referral code <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="wizard-referral-code"
            name="referral-code"
            type="text"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={formState.referralCode}
            onChange={(event) => onFieldChange("referralCode", event.target.value)}
            onBlur={onReferralBlur}
            aria-describedby="wizard-referral-code-feedback"
            className={fieldClass}
          />
          <div id="wizard-referral-code-feedback" className="mt-1.5 space-y-1.5 text-sm" aria-live="polite">
            {referralChecking && <p className="text-muted">Checking referral code…</p>}
            {!referralChecking && referralFeedback?.status === "valid" && (
              <p className="text-foreground">
                {REFERRAL_CODE_APPLIED_MESSAGE}{" "}
                <Link href={REFERRAL_TERMS_LINK} className="font-medium text-secondary underline-offset-2 hover:underline">
                  See terms
                </Link>
              </p>
            )}
            {!referralChecking && referralFeedback?.status === "inactive" && (
              <p className="text-foreground">{REFERRAL_CODE_INACTIVE_MESSAGE}</p>
            )}
            {!referralChecking && referralFeedback?.status === "error" && (
              <p className="text-foreground">{REFERRAL_CODE_CHECK_FAILED_MESSAGE}</p>
            )}
            {!referralChecking && referralFeedback?.status === "rate_limited" && (
              <p className="text-foreground">
                {referralCodeRateLimitedMessage(referralFeedback.retry_after_seconds)}
              </p>
            )}
            {showContinueWithoutReferral && referralFeedback?.status === "inactive" && (
              <button
                type="button"
                onClick={onContinueWithoutReferral}
                disabled={submitting}
                className="font-medium text-secondary underline-offset-2 hover:underline disabled:opacity-60"
              >
                {CONTINUE_WITHOUT_REFERRAL_LABEL}
              </button>
            )}
            {!referralChecking && referralFeedback === null && (
              <p className="text-foreground">
                {BOOKING_REFERRAL_HEADLINE}{" "}
                <Link href={REFERRAL_TERMS_LINK} className="font-medium text-secondary underline-offset-2 hover:underline">
                  See terms
                </Link>
              </p>
            )}
          </div>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor={FIELD_ID.leadSource} className={labelClass}>
            How did you hear about us?
          </label>
          <select
            id={FIELD_ID.leadSource}
            name="lead-source"
            value={formState.leadSource}
            onChange={(event) => onFieldChange("leadSource", event.target.value as LeadSource | "")}
            aria-invalid={showErrors && Boolean(errors.leadSource) ? true : undefined}
            aria-describedby={showErrors && errors.leadSource ? "wizard-lead-source-error" : undefined}
            required
            className={`${fieldClass} sm:max-w-sm ${formState.leadSource ? "" : "text-muted"}`}
          >
            <option value="">Select an option...</option>
            {LEAD_SOURCE_OPTIONS.map((option) => (
              <option key={option.id} value={option.id} className="text-foreground">
                {option.label}
              </option>
            ))}
          </select>
          {showErrors && errors.leadSource && (
            <p id="wizard-lead-source-error" className={errorClass}>
              {errors.leadSource}
            </p>
          )}
        </div>

        <div>
          <p className={labelClass}>State</p>
          <div className={`${fieldClass} flex items-center text-muted`}>Texas (TX)</div>
        </div>
      </div>

      {extrasSlot}

      <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={onBack}
          disabled={submitting}
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-border px-6 py-3 text-sm font-medium text-foreground transition-colors hover:border-secondary disabled:opacity-60"
        >
          Back
        </button>
        <button
          type="button"
          onClick={onSubmit}
          disabled={submitting || referralChecking}
          className="inline-flex min-h-12 flex-1 items-center justify-center rounded-full bg-primary px-8 py-3.5 text-base font-semibold text-foreground transition-colors hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-70 sm:flex-none"
        >
          {referralChecking ? "Checking referral code…" : "Continue"}
        </button>
      </div>
    </div>
  );
}
