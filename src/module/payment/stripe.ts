import Stripe from "stripe";

let stripeClient: Stripe | undefined;

export function getStripeClient(): Stripe {
  const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
  if (!secretKey) {
    throw new Error("Stripe is not configured");
  }
  if (!stripeClient) {
    stripeClient = new Stripe(secretKey);
  }
  return stripeClient;
}

export function getStripeWebhookSecret(): string {
  const secret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new Error("Stripe webhook verification is not configured");
  }
  return secret;
}

export function getStripeCurrency(): string {
  const currency = (process.env.STRIPE_CURRENCY ?? "usd").trim().toLowerCase();
  if (!/^[a-z]{3}$/.test(currency)) {
    throw new Error("Stripe currency configuration is invalid");
  }
  return currency;
}

export function getCurrencyMinorUnitMultiplier(currency: string): number {
  const zeroDecimalCurrencies = new Set([
    "bif",
    "clp",
    "djf",
    "gnf",
    "jpy",
    "kmf",
    "krw",
    "mga",
    "pyg",
    "rwf",
    "ugx",
    "vnd",
    "vuv",
    "xaf",
    "xof",
    "xpf",
  ]);
  const threeDecimalCurrencies = new Set(["bhd", "jod", "kwd", "omr", "tnd"]);
  if (zeroDecimalCurrencies.has(currency)) return 1;
  if (threeDecimalCurrencies.has(currency)) return 1000;
  return 100;
}

export function getCheckoutRedirectUrls(orderId: string): {
  successUrl: string;
  cancelUrl: string;
} {
  const clientUrl = process.env.CLIENT_URL;
  if (!clientUrl) {
    throw new Error("CLIENT_URL is not configured");
  }
  const origin = new URL(clientUrl).origin;
  return {
    successUrl: `${origin}/checkout/success?orderId=${orderId}&session_id={CHECKOUT_SESSION_ID}`,
    cancelUrl: `${origin}/checkout/cancel?orderId=${orderId}`,
  };
}
