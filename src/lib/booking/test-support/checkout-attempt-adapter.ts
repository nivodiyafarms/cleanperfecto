import type Stripe from "stripe";
import { getOrCreateCheckoutSessionUrl as real, type GetOrCreateCheckoutSessionUrlParams } from "../create-checkout-attempt";

type AdapterParams = Omit<GetOrCreateCheckoutSessionUrlParams, "successUrl" | "cancelUrl"> & {
  createSession: (args: { idempotencyKey: string; expiresAtUnix: number | null }) => unknown;
};

/** Fills the identity fields real Stripe sessions carry and routes creates to a spy. */
export async function getOrCreateCheckoutSessionUrl({ createSession, ...params }: AdapterParams): Promise<string> {
  const fill = (s: Partial<Stripe.Checkout.Session>) => ({
    status: "open",
    mode: params.mode,
    customer: params.stripeCustomerId,
    metadata: { booking_order_id: params.bookingOrderId },
    currency: "usd",
    amount_subtotal: params.amount == null ? null : Math.round(params.amount * 100),
    ...s,
  });
  const stripe = {
    checkout: {
      sessions: {
        retrieve: async (id: string) => fill(await params.stripe.checkout.sessions.retrieve(id)),
        create: async (body: Stripe.Checkout.SessionCreateParams, opts: { idempotencyKey: string }) =>
          fill((await createSession({ idempotencyKey: opts.idempotencyKey, expiresAtUnix: body.expires_at ?? null })) as Stripe.Checkout.Session),
      },
    },
  } as unknown as Stripe;
  return real({ ...params, stripe, productName: "Package", successUrl: "https://x.test/ok", cancelUrl: "https://x.test/cancel" });
}
