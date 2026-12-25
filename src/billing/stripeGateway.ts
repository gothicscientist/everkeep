/** The few Stripe calls we make, so tests can replace them. */
import Stripe from 'stripe';

export interface StripeSubscriptionState {
  id: string;
  status: string;
  /** The Ring account it pays for, from the metadata we set at checkout. */
  accountId?: string;
  /** Epoch milliseconds. */
  periodEnd: number;
}

export interface CheckoutInput {
  accountId: string;
  email: string;
  successUrl: string;
  cancelUrl: string;
  idempotencyKey: string;
}

export interface StripeGateway {
  createCheckout(input: CheckoutInput): Promise<string>;
  getSubscription(id: string): Promise<StripeSubscriptionState>;
  cancelSubscription(id: string): Promise<void>;
  /** Throws if the signature is wrong. Returns the subscription the event is about. */
  readWebhook(rawBody: Buffer, signature: string): { subscriptionId?: string };
}

export interface StripeGatewayOptions {
  secretKey: string;
  webhookSecret: string;
  priceId: string;
}

const ACCOUNT_KEY = 'everkeep_account_id';

export function createStripeGateway(options: StripeGatewayOptions): StripeGateway {
  const stripe = new Stripe(options.secretKey);

  async function getSubscription(id: string): Promise<StripeSubscriptionState> {
    const subscription = await stripe.subscriptions.retrieve(id);
    return {
      id: subscription.id,
      status: subscription.status,
      accountId: subscription.metadata[ACCOUNT_KEY],
      periodEnd: Math.max(0, ...subscription.items.data.map((item) => item.current_period_end)) * 1000,
    };
  }

  return {
    async createCheckout(input) {
      const session = await stripe.checkout.sessions.create(
        {
          mode: 'subscription',
          line_items: [{ price: options.priceId, quantity: 1 }],
          client_reference_id: input.accountId,
          customer_email: input.email,
          subscription_data: { metadata: { [ACCOUNT_KEY]: input.accountId } },
          success_url: input.successUrl,
          cancel_url: input.cancelUrl,
        },
        { idempotencyKey: input.idempotencyKey },
      );
      if (!session.url) throw new Error('Stripe returned a checkout session without a URL');
      return session.url;
    },

    getSubscription,

    async cancelSubscription(id) {
      const { status } = await getSubscription(id);
      if (status !== 'canceled' && status !== 'incomplete_expired') {
        await stripe.subscriptions.cancel(id);
      }
    },

    readWebhook(rawBody, signature) {
      const event = stripe.webhooks.constructEvent(rawBody, signature, options.webhookSecret);
      switch (event.type) {
        case 'customer.subscription.created':
        case 'customer.subscription.updated':
        case 'customer.subscription.deleted':
          return { subscriptionId: event.data.object.id };
        case 'checkout.session.completed': {
          const { subscription } = event.data.object;
          return {
            subscriptionId: typeof subscription === 'string' ? subscription : subscription?.id,
          };
        }
        default:
          return {};
      }
    },
  };
}
