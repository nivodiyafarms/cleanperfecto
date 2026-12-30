import "server-only";

import type Stripe from "stripe";
import { isOwnerEquivalent } from "@/lib/admin/rbac/capabilities";
import { resolvePaymentMode, type PaymentMode } from "@/lib/config/runtime-env";
import { paymentReviewFulfillEvent } from "./payment-review";
import { PaymentReviewResolutionRefused, verifyPaymentReviewResolution, type ResolutionRequest } from "./verify-payment-review-resolution";
import { claimAndProcessStripeWebhookEvent } from "./webhook/claim-and-process-stripe-webhook-event";
import type { FulfillmentDeps } from "./webhook/process-stripe-webhook-event";

export interface ResolvePaymentReviewResult {
  resolutionId: string;
  /** "pending" means the resolution is saved and fulfillment should be retried. */
  fulfillment: "not_applicable" | "fulfilled" | "pending";
}

/**
 * Owner-only resolution of one held checkout. Repeating the same request
 * resumes unfinished fulfillment and never records a second resolution.
 */
export async function resolvePaymentReview(
  deps: FulfillmentDeps & { stripe: Stripe; paymentMode?: PaymentMode },
  paymentAttemptId: string,
  request: ResolutionRequest & { adminRole: string }
): Promise<ResolvePaymentReviewResult> {
  if (!isOwnerEquivalent(request.adminRole)) throw new PaymentReviewResolutionRefused("Only an owner can resolve a payment review.");
  const reason = request.reason.trim();
  if (!reason || reason.length > 2000) throw new PaymentReviewResolutionRefused("A reason of up to 2000 characters is required.");
  const paymentMode = deps.paymentMode ?? resolvePaymentMode();

  const attempt = await deps.repo.findPaymentAttemptById(paymentAttemptId);
  const order = attempt && (await deps.repo.findBookingOrderById(attempt.bookingOrderId));
  if (!attempt?.review || !order || !attempt.stripeCheckoutSessionId) throw new PaymentReviewResolutionRefused("No held checkout was found.");

  let resolutionId: string;
  if (attempt.review.resolvedAt) {
    const existing = await deps.repo.findPaymentReviewResolution(attempt.id);
    if (existing?.resolutionType !== request.resolutionType || (request.resolutionType === "payment_refunded" && existing.stripeRefundId !== request.stripeRefundId)) {
      throw new PaymentReviewResolutionRefused("This review was already resolved differently.");
    }
    resolutionId = existing.id;
  } else {
    if (request.resolutionType === "payment_verified" && order.status !== "awaiting_payment") {
      throw new PaymentReviewResolutionRefused(`This booking cannot be fulfilled (status: ${order.status}).`);
    }
    const { resolution } = await verifyPaymentReviewResolution({ stripe: deps.stripe, repo: deps.repo, paymentMode }, attempt, order, { ...request, reason });
    try {
      resolutionId = await deps.repo.resolvePaymentAttemptReview(resolution);
    } catch (error) {
      const code = error instanceof Error ? /PAYMENT_REVIEW_[A-Z_]+(: .*)?/.exec(error.message)?.[0] : undefined;
      if (code) throw new PaymentReviewResolutionRefused(code);
      throw error;
    }
  }

  if (request.resolutionType !== "payment_verified") return { resolutionId, fulfillment: "not_applicable" };

  const event = paymentReviewFulfillEvent(resolutionId, attempt.stripeCheckoutSessionId) as unknown as Stripe.Event;
  const outcome = await claimAndProcessStripeWebhookEvent(
    deps.stripe, deps.repo, event, deps.schedulingRepo, deps.consentRepo, deps.paymentGateway, paymentMode, deps.agreedQuoteInvitationRepo
  ).catch((error: unknown) => ({ outcome: "failed" as const, error: String(error) }));
  if (outcome.outcome === "failed") {
    console.error(`[booking] fulfillment for payment review resolution ${resolutionId} failed: ${outcome.error}`);
    return { resolutionId, fulfillment: "pending" };
  }
  if (outcome.outcome === "processed") return { resolutionId, fulfillment: "fulfilled" };
  const current = await deps.repo.findBookingOrderById(order.id);
  return { resolutionId, fulfillment: current?.status === "payment_completed" || current?.status === "confirmed" ? "fulfilled" : "pending" };
}
