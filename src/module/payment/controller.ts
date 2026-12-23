import type { Request, Response } from "express";
import Stripe from "stripe";
import { ObjectId } from "mongodb";
import { findOrderById } from "../order/model.js";
import {
  completePayment,
  failPayment,
  findPaymentById,
  findPaymentForSession,
  insertPendingPayment,
  isDuplicatePaymentKey,
  listBuyerPayments,
  markPaymentCreationFailed,
  reserveOrderForPayment,
  saveStripeSession,
  type Payment,
} from "./model.js";
import {
  getCheckoutRedirectUrls,
  getCurrencyMinorUnitMultiplier,
  getStripeClient,
  getStripeCurrency,
  getStripeWebhookSecret,
} from "./stripe.js";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validObjectId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);
}

function authenticatedBuyerId(req: Request): string | undefined {
  return validObjectId(req.user?.sub) ? req.user.sub : undefined;
}

function publicPayment(payment: Payment) {
  return {
    id: payment._id.toHexString(),
    orderId: payment.orderId.toHexString(),
    buyerId: payment.buyerId,
    sellerId: payment.sellerId,
    stripeSessionId: payment.stripeSessionId,
    stripePaymentIntentId: payment.stripePaymentIntentId,
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

function parsePage(req: Request): { page: number; limit: number } | undefined {
  const rawPage = req.query.page;
  const rawLimit = req.query.limit;
  if (
    (rawPage !== undefined && typeof rawPage !== "string") ||
    (rawLimit !== undefined && typeof rawLimit !== "string")
  ) {
    return undefined;
  }
  const page = rawPage === undefined ? 1 : Number(rawPage);
  const limit = rawLimit === undefined ? 25 : Number(rawLimit);
  if (
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger(limit) ||
    page < 1 ||
    page > 100_000 ||
    limit < 1 ||
    limit > 100
  ) {
    return undefined;
  }
  return { page, limit };
}

export async function createCheckoutSession(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = authenticatedBuyerId(req);
  if (!buyerId) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated buyer is required",
    });
    return;
  }
  if (!isRecord(req.body) || Object.keys(req.body).some((key) => key !== "orderId")) {
    res.status(400).json({
      success: false,
      message: "Only orderId may be provided",
    });
    return;
  }
  if (!validObjectId(req.body.orderId)) {
    res.status(400).json({ success: false, message: "Invalid order ID" });
    return;
  }

  const orderId = new ObjectId(req.body.orderId);
  let payment: Payment | undefined;
  try {
    const order = await findOrderById(orderId);
    if (!order || order.buyerId !== buyerId) {
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }
    if (
      order.paymentStatus !== "unpaid" ||
      (order.status !== "pending" && order.status !== "confirmed")
    ) {
      res.status(409).json({
        success: false,
        message: "Order is not eligible for payment",
      });
      return;
    }

    const currency = getStripeCurrency();
    const multiplier = getCurrencyMinorUnitMultiplier(currency);
    const scaledAmount = order.totalPrice * multiplier;
    const scaledUnitAmount = order.unitPrice * multiplier;
    const amount = Math.round(scaledAmount);
    const unitAmount = Math.round(scaledUnitAmount);
    if (
      !Number.isSafeInteger(amount) ||
      amount < 1 ||
      !Number.isSafeInteger(unitAmount) ||
      unitAmount < 1 ||
      Math.abs(scaledAmount - amount) > 1e-7 ||
      Math.abs(scaledUnitAmount - unitAmount) > 1e-7 ||
      unitAmount * order.quantity !== amount
    ) {
      res.status(409).json({
        success: false,
        message: "Order amount is invalid",
      });
      return;
    }

    payment = await insertPendingPayment({
      orderId,
      buyerId,
      sellerId: order.sellerId,
      amount,
      currency,
    });
    const reserved = await reserveOrderForPayment(orderId, buyerId, payment._id);
    if (!reserved) {
      await markPaymentCreationFailed(payment._id, orderId);
      res.status(409).json({
        success: false,
        message: "Order is no longer eligible for payment",
      });
      return;
    }

    const stripe = getStripeClient();
    const redirectUrls = getCheckoutRedirectUrls(orderId.toHexString());
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        line_items: [
          {
            quantity: order.quantity,
            price_data: {
              currency,
              unit_amount: unitAmount,
              product_data: {
                name: order.listingSnapshot.title,
                description: `SellKoro order ${orderId.toHexString()}`,
              },
            },
          },
        ],
        metadata: {
          paymentId: payment._id.toHexString(),
          orderId: orderId.toHexString(),
          buyerId,
        },
        payment_intent_data: {
          metadata: {
            paymentId: payment._id.toHexString(),
            orderId: orderId.toHexString(),
            buyerId,
          },
        },
        success_url: redirectUrls.successUrl,
        cancel_url: redirectUrls.cancelUrl,
        expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      },
      { idempotencyKey: `sellkoro-payment-${payment._id.toHexString()}` }
    );

    if (!session.url) {
      await markPaymentCreationFailed(payment._id, orderId);
      res.status(502).json({
        success: false,
        message: "Stripe did not return a checkout URL",
      });
      return;
    }
    const paymentIntentId =
      typeof session.payment_intent === "string"
        ? session.payment_intent
        : session.payment_intent?.id;
    const saved = await saveStripeSession(
      payment._id,
      session.id,
      paymentIntentId
    );
    if (!saved) {
      try {
        await stripe.checkout.sessions.expire(session.id);
      } catch {
        console.error("Could not expire an unpersisted Stripe Checkout session");
      }
      await markPaymentCreationFailed(payment._id, orderId);
      res.status(500).json({
        success: false,
        message: "Could not persist the Stripe Checkout session",
      });
      return;
    }

    res.status(201).json({
      success: true,
      data: {
        paymentId: payment._id.toHexString(),
        orderId: orderId.toHexString(),
        checkoutUrl: session.url,
        sessionId: session.id,
        amount,
        currency,
        status: "pending",
      },
    });
  } catch (error: unknown) {
    if (payment) {
      try {
        await markPaymentCreationFailed(payment._id, orderId);
      } catch {
        console.error("Could not release order after Checkout creation failure");
      }
    }
    if (isDuplicatePaymentKey(error)) {
      res.status(409).json({
        success: false,
        message: "A payment session already exists for this order",
      });
      return;
    }
    console.error("Stripe Checkout session creation failed");
    res.status(502).json({
      success: false,
      message:
        error instanceof Error && error.message === "Stripe is not configured"
          ? "Payments are not configured"
          : "Could not create a checkout session",
    });
  }
}

export async function getMyPayments(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = authenticatedBuyerId(req);
  const pagination = parsePage(req);
  if (!buyerId) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated buyer is required",
    });
    return;
  }
  if (!pagination) {
    res.status(400).json({
      success: false,
      message: "Invalid pagination values",
    });
    return;
  }
  try {
    const result = await listBuyerPayments(
      buyerId,
      pagination.page,
      pagination.limit
    );
    res.status(200).json({
      success: true,
      data: result.data.map(publicPayment),
      pagination: {
        ...pagination,
        totalItems: result.totalItems,
        totalPages: Math.ceil(result.totalItems / pagination.limit),
      },
    });
  } catch {
    console.error("Buyer payment list failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve payments",
    });
  }
}

export async function getPayment(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = authenticatedBuyerId(req);
  const id = req.params.id;
  if (!buyerId) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated buyer is required",
    });
    return;
  }
  if (!validObjectId(id)) {
    res.status(400).json({ success: false, message: "Invalid payment ID" });
    return;
  }
  try {
    const payment = await findPaymentById(new ObjectId(id), buyerId);
    if (!payment) {
      res.status(404).json({ success: false, message: "Payment not found" });
      return;
    }
    res.status(200).json({ success: true, data: publicPayment(payment) });
  } catch {
    console.error("Buyer payment detail lookup failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve payment",
    });
  }
}

function stripeMetadataId(
  metadata: Stripe.Metadata | null | undefined
): ObjectId | undefined {
  const value = metadata?.paymentId;
  return validObjectId(value) ? new ObjectId(value) : undefined;
}

async function applyCheckoutSuccess(
  session: Stripe.Checkout.Session
): Promise<boolean> {
  const paymentId = stripeMetadataId(session.metadata);
  if (!paymentId) return false;
  const payment = await findPaymentForSession(paymentId, session.id);
  if (!payment) return false;
  if (
    session.amount_total !== payment.amount ||
    session.currency?.toLowerCase() !== payment.currency
  ) {
    return false;
  }
  if (payment.status !== "pending") {
    return payment.status === "paid" ||
      payment.status === "failed" ||
      payment.status === "expired";
  }
  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id;
  return completePayment(payment, session.id, paymentIntentId);
}

async function applyCheckoutFailure(
  session: Stripe.Checkout.Session,
  status: "failed" | "expired"
): Promise<boolean> {
  const paymentId = stripeMetadataId(session.metadata);
  if (!paymentId) return false;
  const payment = await findPaymentForSession(paymentId, session.id);
  if (!payment) return false;
  if (
    session.amount_total !== payment.amount ||
    session.currency?.toLowerCase() !== payment.currency
  ) {
    return false;
  }
  if (payment.status !== "pending") {
    return payment.status === "paid" ||
      payment.status === "failed" ||
      payment.status === "expired";
  }
  return failPayment(payment, status, session.id);
}

export async function processStripeEvent(
  event: Stripe.Event
): Promise<void> {
  switch (event.type) {
    case "checkout.session.completed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.payment_status === "paid") {
        if (!(await applyCheckoutSuccess(session))) {
          throw new Error("Could not reconcile successful Checkout payment");
        }
      }
      return;
    }
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (!(await applyCheckoutSuccess(session))) {
        throw new Error("Could not reconcile asynchronous Checkout payment");
      }
      return;
    }
    case "checkout.session.async_payment_failed": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (!(await applyCheckoutFailure(session, "failed"))) {
        throw new Error("Could not reconcile failed Checkout payment");
      }
      return;
    }
    case "checkout.session.expired": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (!(await applyCheckoutFailure(session, "expired"))) {
        throw new Error("Could not reconcile expired Checkout session");
      }
      return;
    }
    case "payment_intent.payment_failed": {
      const paymentIntent = event.data.object as Stripe.PaymentIntent;
      const paymentId = stripeMetadataId(paymentIntent.metadata);
      if (!paymentId) return;
      const payment = await findPaymentById(paymentId, paymentIntent.metadata.buyerId ?? "");
      if (payment && !(await failPayment(payment, "failed"))) {
        throw new Error("Could not reconcile failed PaymentIntent");
      }
      return;
    }
    default:
      return;
  }
}

export async function stripeWebhook(
  req: Request,
  res: Response
): Promise<void> {
  const signature = req.headers["stripe-signature"];
  if (!Buffer.isBuffer(req.body) || typeof signature !== "string") {
    res.status(400).send("Invalid Stripe webhook request");
    return;
  }
  let webhookSecret: string;
  try {
    webhookSecret = getStripeWebhookSecret();
  } catch {
    res.status(503).send("Stripe webhook verification is not configured");
    return;
  }
  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(
      req.body,
      signature,
      webhookSecret
    );
  } catch {
    res.status(400).send("Invalid Stripe webhook signature");
    return;
  }
  try {
    await processStripeEvent(event);
    res.status(200).json({ received: true });
  } catch {
    console.error("Stripe webhook processing failed");
    res.status(500).json({ received: false });
  }
}
