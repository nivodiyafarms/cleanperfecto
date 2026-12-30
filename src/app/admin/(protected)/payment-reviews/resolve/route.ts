import { NextResponse, type NextRequest } from "next/server";
import { AdminUnauthorizedError, requireAdmin, type AdminSession } from "@/lib/admin/require-admin";
import { isOwnerEquivalent } from "@/lib/admin/rbac/capabilities";
import { isPaymentReviewResolutionType } from "@/lib/booking/payment-review";
import { resolvePaymentReview } from "@/lib/booking/resolve-payment-review";
import { getStripeClient } from "@/lib/booking/stripe/client";
import { createSupabaseBookingRepository } from "@/lib/booking/supabase-booking-repository";
import { PaymentReviewResolutionRefused } from "@/lib/booking/verify-payment-review-resolution";
import { createSupabaseConsentRepository } from "@/lib/consent/consent-repository";
import { createSupabaseAgreedQuoteInvitationRepository } from "@/lib/instant-quote/supabase-agreed-quote-invitation-repository";
import { createStripeVisitPaymentGateway } from "@/lib/payments/visit-payment-gateway";
import { createSupabaseSchedulingRepository } from "@/lib/scheduling/supabase-scheduling-repository";

export const runtime = "nodejs";

const fail = (status: number, error: string) => NextResponse.json({ error }, { status });

/** Owner-only endpoint for the manual procedure in docs/payment-safety-migration.md. It has no interface. */
export async function POST(request: NextRequest) {
  let admin: AdminSession;
  try {
    admin = await requireAdmin();
  } catch (error) {
    if (error instanceof AdminUnauthorizedError) return fail(403, "Forbidden");
    throw error;
  }
  if (!isOwnerEquivalent(admin.role)) return fail(403, "Forbidden");

  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? request.nextUrl.host;
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return fail(403, "Same-origin request required");
  if (!request.headers.get("content-type")?.startsWith("application/json")) return fail(415, "JSON body required");

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const { paymentAttemptId, resolutionType, reason, stripeRefundId } = body ?? {};
  if (typeof paymentAttemptId !== "string" || !isPaymentReviewResolutionType(resolutionType) || typeof reason !== "string") {
    return fail(400, "paymentAttemptId, resolutionType and reason are required");
  }
  if (resolutionType === "payment_refunded" && typeof stripeRefundId !== "string") return fail(400, "stripeRefundId is required");

  try {
    const result = await resolvePaymentReview(
      {
        stripe: getStripeClient(),
        repo: createSupabaseBookingRepository(),
        schedulingRepo: createSupabaseSchedulingRepository(),
        consentRepo: createSupabaseConsentRepository(),
        paymentGateway: createStripeVisitPaymentGateway(),
        agreedQuoteInvitationRepo: createSupabaseAgreedQuoteInvitationRepository(),
      },
      paymentAttemptId,
      {
        resolutionType,
        reason,
        stripeRefundId: typeof stripeRefundId === "string" ? stripeRefundId : null,
        adminUserId: admin.adminUserId,
        adminRole: admin.role,
      }
    );
    return NextResponse.json(result, { status: result.fulfillment === "pending" ? 202 : 200 });
  } catch (error) {
    if (error instanceof PaymentReviewResolutionRefused) return fail(409, error.message);
    console.error("[admin] payment review resolution error:", error);
    return fail(500, "Resolution could not be completed. Check the review state before retrying.");
  }
}
