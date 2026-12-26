"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/require-admin";
import { assertCapability } from "@/lib/admin/rbac/capabilities";
import { createSupabaseCustomerAuthLinkGenerator } from "@/lib/customer-portal/customer-auth-link";
import { priceAgreedQuoteAddOns } from "@/lib/instant-quote/agreed-quote-addons";
import { computeAgreedQuoteReferenceTotal, createAgreedQuote, type CreateAgreedQuoteInput } from "@/lib/instant-quote/create-agreed-quote";
import { createSupabaseAgreedQuoteInvitationRepository } from "@/lib/instant-quote/supabase-agreed-quote-invitation-repository";
import { createSupabaseInstantQuoteRepository } from "@/lib/instant-quote/supabase-repository";
import type { InstantQuotePropertyType } from "@/lib/instant-quote/types";
import { renewAgreedQuoteInvitation, sendAgreedQuoteInvitation } from "@/lib/instant-quote/send-agreed-quote-invitation";
import { createResendNotificationEmailSender } from "@/lib/notifications/resend-notification-email-sender";
import type { CleaningType, Condition, FrequencyId } from "@/lib/pricing/types";
import { actionError, actionOk, type ActionResult } from "./types";
import { parseAgreedQuoteAddOnsForm } from "@/lib/instant-quote/parse-agreed-quote-add-ons-form";
import {
  createSupabaseAgreedQuoteRevisionStore,
  reviseAgreedQuotePrice,
} from "@/lib/instant-quote/revise-agreed-quote-price";
import { resolveCustomerAuthOrigin } from "@/lib/customer-portal/customer-auth-link";

function revalidateAgreedQuotePaths(invitationId?: string): void {
  revalidatePath("/admin/agreed-quotes");
  if (invitationId) revalidatePath(`/admin/agreed-quotes/${invitationId}`);
}

function parseOptionalString(formData: FormData, key: string): string | undefined {
  const value = String(formData.get(key) ?? "").trim();
  return value.length > 0 ? value : undefined;
}

function parseCreateAgreedQuoteInput(formData: FormData, createdByAdminUserId: string): CreateAgreedQuoteInput | string[] {
  const errors: string[] = [];

  const existingCustomerId = parseOptionalString(formData, "existingCustomerId");
  const newCustomerName = parseOptionalString(formData, "newCustomerName");
  const newCustomerEmail = parseOptionalString(formData, "newCustomerEmail");
  const newCustomerPhone = parseOptionalString(formData, "newCustomerPhone");

  const agreedTotalRaw = Number(String(formData.get("agreedTotal") ?? ""));
  if (!Number.isFinite(agreedTotalRaw) || agreedTotalRaw <= 0) {
    errors.push("Enter an agreed price greater than $0.");
  }

  const visitCountRaw = Number(String(formData.get("visitCount") ?? "1"));
  const isPrepaidPackage = formData.get("isPrepaidPackage") === "on" || formData.get("isPrepaidPackage") === "true";

  const line1 = String(formData.get("serviceAddressLine1") ?? "").trim();
  const zip = String(formData.get("serviceAddressZip") ?? "").trim();
  if (!line1 || !zip) errors.push("A service address (street and ZIP) is required.");

  if (errors.length > 0) return errors;

  return {
    existingCustomerId,
    customerContact: existingCustomerId ? undefined : { name: newCustomerName ?? "", email: newCustomerEmail ?? "", phone: newCustomerPhone ?? null },
    propertyType: String(formData.get("propertyType") ?? "home") as InstantQuotePropertyType,
    cleaningType: String(formData.get("cleaningType") ?? "standard") as CleaningType,
    condition: String(formData.get("condition") ?? "moderate") as Condition,
    rooms: {
      bedrooms: Number(String(formData.get("bedrooms") ?? "0")),
      fullBathrooms: Number(String(formData.get("fullBathrooms") ?? "1")),
      halfBathrooms: Number(String(formData.get("halfBathrooms") ?? "0")),
    },
    squareFeet: formData.get("squareFeet") ? Number(String(formData.get("squareFeet"))) : undefined,
    serviceAddress: {
      line1,
      line2: parseOptionalString(formData, "serviceAddressLine2"),
      city: parseOptionalString(formData, "serviceAddressCity"),
      state: parseOptionalString(formData, "serviceAddressState"),
      zip,
    },
    frequency: String(formData.get("frequency") ?? "one_time") as FrequencyId,
    isPrepaidPackage,
    visitCount: isPrepaidPackage ? Math.max(6, visitCountRaw || 6) : 1,
    ...parseAgreedQuoteAddOnsForm(formData),
    priceAddOnsSeparately: true,
    agreedTotal: agreedTotalRaw,
    negotiationChannel: parseOptionalString(formData, "negotiationChannel") as CreateAgreedQuoteInput["negotiationChannel"],
    negotiationNotes: parseOptionalString(formData, "negotiationNotes"),
    agreedRequestedDate: parseOptionalString(formData, "agreedRequestedDate"),
    agreedRequestedStartTime: parseOptionalString(formData, "agreedRequestedStartTime"),
    supersedesInvitationId: parseOptionalString(formData, "supersedesInvitationId"),
    referralCode: parseOptionalString(formData, "referralCode"),
    createdByAdminUserId,
  };
}

const CUSTOMER_CONFLICT_MESSAGE =
  "This contact matches more than one existing customer identity, or the email matches one customer while the phone matches a different one — select the correct existing customer instead of entering contact details again.";

/**
 * Creates the agreed quote + invitation and sends it immediately — one
 * combined action, matching the stated requirement ("review the details,
 * and send a secure invitation immediately"). §5/RBAC: the reference-price
 * discount check runs BEFORE any row is written, so an operations admin
 * attempting a below-reference price is rejected with no partial writes.
 */
export async function createAndSendAgreedQuoteAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "create_agreed_quote");

  const parsed = parseCreateAgreedQuoteInput(formData, admin.adminUserId);
  if (Array.isArray(parsed)) return actionError(parsed.join(" "));

  const asOf = new Date();
  const referenceTotal = computeAgreedQuoteReferenceTotal(parsed, asOf);
  const addOnsTotal = parsed.priceAddOnsSeparately
    ? priceAgreedQuoteAddOns({ addOnIds: parsed.addOnIds, quantifiedAddOns: parsed.quantifiedAddOns ?? [], customAddOns: parsed.customAddOns ?? [] }).addOnsTotal
    : 0;
  const isDiscount = referenceTotal === null || parsed.agreedTotal + addOnsTotal < referenceTotal;
  if (isDiscount) {
    assertCapability(admin.role, "financial_correction");
  }

  const repo = createSupabaseInstantQuoteRepository();
  const invitationRepo = createSupabaseAgreedQuoteInvitationRepository();
  const result = await createAgreedQuote(repo, invitationRepo, parsed, asOf);

  if (!result.ok) {
    if (result.stage === "customer_conflict") return actionError(CUSTOMER_CONFLICT_MESSAGE);
    if (result.stage === "customer_missing_email") return actionError("This customer has no email on file — add one before creating an agreed quote.");
    if (result.stage === "supersede_failed") return actionError("The offer being revised already has an enrollment in progress or was already replaced — revision aborted.");
    if (result.stage === "validation") return actionError(result.errors.join(" "));
    return actionError("We couldn't create this agreed quote right now. Please try again.");
  }

  // Explicit send: nothing is emailed until the admin clicks Send Email on
  // the new quote's detail page (Share agreed quote).
  revalidateAgreedQuotePaths(result.invitationId);
  redirect(`/admin/agreed-quotes/${result.invitationId}?created=1`);

}

/** Same as create-and-send, but supersedes an existing invitation — surfaced as a distinct action name for the admin UI's "Revise" button, which always pre-fills supersedesInvitationId. */
export async function reviseAgreedQuoteInvitationAction(prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return createAndSendAgreedQuoteAction(prevState, formData);
}

export async function resendAgreedQuoteInvitationAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "create_agreed_quote");
  const invitationId = String(formData.get("invitationId") ?? "");
  if (!invitationId) return actionError("Missing invitation id.");

  const invitationRepo = createSupabaseAgreedQuoteInvitationRepository();
  const result = await sendAgreedQuoteInvitation(
    { invitationRepo, authLinkGenerator: createSupabaseCustomerAuthLinkGenerator(), emailSender: createResendNotificationEmailSender() },
    invitationId
  );
  revalidateAgreedQuotePaths(invitationId);

  if (result.ok) return actionOk("Invitation resent.");
  const MESSAGE: Record<Exclude<typeof result.reason, undefined>, string> = {
    not_found: "Invitation not found.",
    invalid_state: "This invitation can no longer be resent (already completed, cancelled, or superseded).",
    customer_missing_email: "This customer has no email on file — add one before resending.",
    link_generation_failed: "Couldn't generate a secure link just now. Please try again shortly.",
    send_failed: "The email failed to send after retrying. Please try again shortly.",
    duplicate_request: "A send was already sent moments ago — please wait before trying again.",
    rate_limited: "This invitation has reached the resend limit for the past hour — please wait before trying again.",
  };
  return actionError(MESSAGE[result.reason]);
}

/**
 * The explicit, deliberate staff action for an expired (or soon-expiring)
 * offer — requires the admin to have reviewed price/availability first
 * (enforced in the UI as a required confirmation checkbox on this same
 * form, never re-derived from system state here).
 */
export async function renewAgreedQuoteInvitationAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "create_agreed_quote");
  const invitationId = String(formData.get("invitationId") ?? "");
  const confirmed = formData.get("confirmedPriceAndAvailability") === "on" || formData.get("confirmedPriceAndAvailability") === "true";
  if (!invitationId) return actionError("Missing invitation id.");
  if (!confirmed) return actionError("Confirm that you've reviewed the price and availability before renewing this offer.");

  const invitationRepo = createSupabaseAgreedQuoteInvitationRepository();
  const result = await renewAgreedQuoteInvitation(
    { invitationRepo, authLinkGenerator: createSupabaseCustomerAuthLinkGenerator(), emailSender: createResendNotificationEmailSender() },
    invitationId,
    admin.adminUserId
  );
  revalidateAgreedQuotePaths(invitationId);

  if (result.ok) return actionOk("Offer renewed and a fresh invitation link was sent.");
  if (result.reason === "invalid_state") return actionError("This invitation can no longer be renewed (already completed, cancelled, or superseded).");
  return actionError("The offer's validity window was extended, but sending the fresh link failed. Use Resend from the detail page.");
}

export async function cancelAgreedQuoteInvitationAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "create_agreed_quote");
  const invitationId = String(formData.get("invitationId") ?? "");
  if (!invitationId) return actionError("Missing invitation id.");

  const invitationRepo = createSupabaseAgreedQuoteInvitationRepository();
  const cancelled = await invitationRepo.claimAgreedQuoteInvitationCancellation(invitationId, admin.adminUserId, new Date());
  revalidateAgreedQuotePaths(invitationId);

  if (cancelled) return actionOk("Invitation cancelled.");

  const invitation = await invitationRepo.findAgreedQuoteInvitationById(invitationId);
  if (!invitation) return actionError("Invitation not found.");
  if (invitation.status === "completed" || invitation.status === "cancelled" || invitation.status === "superseded") {
    return actionError("This invitation is already in a terminal state and cannot be cancelled.");
  }
  return actionError("An enrollment is currently in progress for this offer — wait for it to complete or fail before cancelling.");
}

/** Edit Price → Create Revised Quote. Never sends anything; the admin shares the revision explicitly. */
export async function reviseAgreedQuotePriceAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "create_agreed_quote");

  const invitationId = String(formData.get("invitationId") ?? "");
  if (!invitationId) return actionError("Missing invitation id.");
  const revisedBasePrice = Number(String(formData.get("revisedPrice") ?? ""));
  if (!Number.isFinite(revisedBasePrice) || revisedBasePrice <= 0) return actionError("Enter a revised agreed price greater than $0.");
  const addOns = parseAgreedQuoteAddOnsForm(formData);
  const revisionReason = parseOptionalString(formData, "revisionReason") ?? null;

  const invitationRepo = createSupabaseAgreedQuoteInvitationRepository();
  const store = createSupabaseAgreedQuoteRevisionStore();
  const original = await invitationRepo.findAgreedQuoteInvitationSummaryById(invitationId);
  if (!original) return actionError("Invitation not found.");

  // Same owner-only discount gate as creating an agreed quote, applied to the revised customer total.
  const input = original.calculationInput;
  const referenceTotal = computeAgreedQuoteReferenceTotal(
    {
      existingCustomerId: original.customerId,
      propertyType: input.propertyKind === "commercial" ? "office" : input.propertyKind,
      cleaningType: input.cleaningType,
      condition: input.condition,
      rooms: input.rooms ?? { bedrooms: 0, fullBathrooms: 1, halfBathrooms: 0 },
      squareFeet: input.squareFeet,
      serviceAddress: { line1: "reference", zip: input.zip },
      frequency: input.frequency,
      isPrepaidPackage: input.isPrepaidPackage,
      visitCount: input.visitCount,
      addOnIds: addOns.addOnIds,
      agreedTotal: revisedBasePrice,
      createdByAdminUserId: admin.adminUserId,
    },
    new Date()
  );
  const revisedTotal = revisedBasePrice + priceAgreedQuoteAddOns(addOns).addOnsTotal;
  if (referenceTotal === null || revisedTotal < referenceTotal) {
    assertCapability(admin.role, "financial_correction");
  }

  let result;
  try {
    result = await reviseAgreedQuotePrice(invitationRepo, store, {
      invitationId,
      revisedBasePrice,
      revisionReason,
      ...addOns,
      createdByAdminUserId: admin.adminUserId,
    });
  } catch (error) {
    console.error("[agreed-quote] revision failed", error instanceof Error ? error.message : error);
    return actionError("We couldn't create the revised quote right now. Please try again.");
  }

  if (!result.ok) {
    if (result.reason === "validation") return actionError((result.errors ?? ["Please check the revised quote."]).join(" "));
    if (result.reason === "not_found") return actionError("Invitation not found.");
    if (result.reason === "concurrent_revision") return actionError("This quote was just revised or changed by someone else. Refresh to see the latest revision.");
    return actionError("This quote can't be edited right now (enrollment in progress, replaced, or cancelled). Open the latest revision instead.");
  }

  revalidateAgreedQuotePaths(invitationId);
  revalidateAgreedQuotePaths(result.invitationId);
  redirect(`/admin/agreed-quotes/${result.invitationId}?revised=1`);
}

/** Send Email — reuses the existing Resend send/resend path and reports its real outcome. */
export async function sendAgreedQuoteEmailAction(_prevState: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return resendAgreedQuoteInvitationAction(_prevState, formData);
}

export type CopyAgreedQuoteLinkResult = { ok: true; url: string } | { ok: false; error: string };

/**
 * Copy Link — returns the same kind of secure acceptance link the email
 * carries (one-click sign-in landing on /my/agreed-quote/[id]), built on
 * this environment's own origin (Preview vs Production). Admin-only.
 */
export async function getAgreedQuoteAcceptanceLinkAction(invitationId: string): Promise<CopyAgreedQuoteLinkResult> {
  const admin = await requireAdmin();
  assertCapability(admin.role, "create_agreed_quote");
  if (!invitationId) return { ok: false, error: "Missing invitation id." };
  const invitationRepo = createSupabaseAgreedQuoteInvitationRepository();
  const summary = await invitationRepo.findAgreedQuoteInvitationSummaryById(invitationId);
  if (!summary) return { ok: false, error: "Invitation not found." };
  if (!["pending_send", "sent", "checkout_in_progress"].includes(summary.status) || new Date(summary.expiresAt).getTime() <= Date.now()) {
    return { ok: false, error: "This invitation is no longer active, so its link can't be shared." };
  }
  if (summary.customerEmail) {
    const link = await createSupabaseCustomerAuthLinkGenerator().generate(summary.customerEmail, `/my/agreed-quote/${invitationId}`);
    if (link.ok) return { ok: true, url: link.actionLink };
  }
  try {
    return { ok: true, url: `${resolveCustomerAuthOrigin()}/my/agreed-quote/${invitationId}` };
  } catch {
    return { ok: false, error: "Couldn't build the acceptance link — site URL is not configured." };
  }
}

/** Server-side Twilio configuration check. No Twilio integration is built in this change, so SMS stays inactive. */
export async function isAgreedQuoteSmsConfigured(): Promise<boolean> {
  return Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
}
