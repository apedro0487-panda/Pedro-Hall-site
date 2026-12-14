import Stripe from 'stripe';

export interface PaymentChargeRequest {
  orderId: number;
  orderNumber: string;
  amountCents: number;
  currency?: string;
  idempotencyKey: string;
  customerEmail: string;
  paymentMethodToken?: string;
}

export interface PaymentChargeResult {
  provider: 'stripe' | 'test_mode';
  providerRef: string;
  status: 'succeeded' | 'requires_action' | 'failed';
  isTestMode: boolean;
  clientSecret?: string;
  message: string;
}

export interface PaymentRefundResult {
  provider: 'stripe' | 'test_mode';
  providerRef: string;
  status: 'succeeded' | 'failed';
  message: string;
}

export function isStripeConfigured(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_SECRET_KEY.trim().startsWith('sk_'));
}

function getStripeClient(): Stripe | null {
  if (!isStripeConfigured()) return null;
  return new Stripe(process.env.STRIPE_SECRET_KEY!.trim());
}

export async function processOrderPayment(req: PaymentChargeRequest): Promise<PaymentChargeResult> {
  const stripe = getStripeClient();
  if (stripe) {
    const intent = await stripe.paymentIntents.create(
      {
        amount: req.amountCents,
        currency: req.currency || 'usd',
        receipt_email: req.customerEmail,
        metadata: {
          orderId: String(req.orderId),
          orderNumber: req.orderNumber,
        },
        automatic_payment_methods: { enabled: true },
      },
      { idempotencyKey: req.idempotencyKey }
    );
    return {
      provider: 'stripe',
      providerRef: intent.id,
      status: intent.status === 'succeeded' ? 'succeeded' : 'requires_action',
      isTestMode: false,
      clientSecret: intent.client_secret || undefined,
      message: 'Stripe PaymentIntent created; awaiting confirmation/webhook.',
    };
  }

  // Explicit Development Test Payment Mode when Stripe credentials are not configured
  const simulateFail = req.paymentMethodToken === 'tok_test_fail';
  if (simulateFail) {
    return {
      provider: 'test_mode',
      providerRef: `test_fail_${Date.now()}`,
      status: 'failed',
      isTestMode: true,
      message: 'Simulated card decline in Development Test Payment Mode.',
    };
  }

  return {
    provider: 'test_mode',
    providerRef: `test_pi_${req.orderNumber}_${Date.now()}`,
    status: 'succeeded',
    isTestMode: true,
    message: 'Payment recorded via Development Test Payment Mode (Stripe credentials not configured).',
  };
}

export async function processOrderRefund(
  provider: string,
  providerRef: string,
  amountCents: number,
  reason: string
): Promise<PaymentRefundResult> {
  const stripe = getStripeClient();
  if (provider === 'stripe' && stripe) {
    const refund = await stripe.refunds.create({
      payment_intent: providerRef,
      amount: amountCents,
      reason: 'requested_by_customer',
      metadata: { note: reason },
    });
    return {
      provider: 'stripe',
      providerRef: refund.id,
      status: refund.status === 'succeeded' ? 'succeeded' : 'failed',
      message: `Stripe refund status: ${refund.status}`,
    };
  }

  return {
    provider: 'test_mode',
    providerRef: `test_re_${Date.now()}`,
    status: 'succeeded',
    message: 'Refund processed in Development Test Payment Mode.',
  };
}

export function verifyStripeWebhookSignature(
  rawBody: string | Buffer,
  signatureHeader: string | undefined
): { valid: boolean; event?: Stripe.Event; reason?: string } {
  const stripe = getStripeClient();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!stripe || !webhookSecret) {
    return { valid: false, reason: 'Stripe webhook secret not configured on server' };
  }
  if (!signatureHeader) {
    return { valid: false, reason: 'Missing stripe-signature header' };
  }
  try {
    const event = stripe.webhooks.constructEvent(rawBody, signatureHeader, webhookSecret);
    return { valid: true, event };
  } catch (err) {
    return { valid: false, reason: err instanceof Error ? err.message : 'Invalid webhook signature' };
  }
}
