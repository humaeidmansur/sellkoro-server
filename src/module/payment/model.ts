import { ObjectId, type OptionalId } from "mongodb";
import { getDB } from "../../config/db.js";

export type PaymentStatus = "pending" | "paid" | "failed" | "expired";

export interface Payment {
  _id: ObjectId;
  orderId: ObjectId;
  buyerId: string;
  sellerId: string;
  stripeSessionId?: string;
  stripePaymentIntentId?: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  createdAt: Date;
  updatedAt: Date;
}

interface NewPayment {
  orderId: ObjectId;
  buyerId: string;
  sellerId: string;
  amount: number;
  currency: string;
}

let indexSetup: Promise<void> | undefined;

async function ensureIndexes(): Promise<void> {
  if (!indexSetup) {
    const payments = getDB().collection<Payment>("payments");
    indexSetup = Promise.all([
      payments.createIndex(
        { orderId: 1 },
        {
          name: "payments_one_active_payment_per_order",
          unique: true,
          partialFilterExpression: {
            status: { $in: ["pending", "paid"] },
          },
        }
      ),
      payments.createIndex(
        { stripeSessionId: 1 },
        {
          name: "payments_unique_stripe_session",
          unique: true,
          partialFilterExpression: { stripeSessionId: { $type: "string" } },
        }
      ),
      payments.createIndex(
        { stripePaymentIntentId: 1 },
        {
          name: "payments_unique_payment_intent",
          unique: true,
          partialFilterExpression: {
            stripePaymentIntentId: { $type: "string" },
          },
        }
      ),
      payments.createIndex(
        { buyerId: 1, createdAt: -1 },
        { name: "payments_buyer_createdAt" }
      ),
    ])
      .then(() => undefined)
      .catch((error: unknown) => {
        indexSetup = undefined;
        throw error;
      });
  }
  await indexSetup;
}

export async function insertPendingPayment(
  input: NewPayment
): Promise<Payment> {
  await ensureIndexes();
  const now = new Date();
  const payment: OptionalId<Payment> = {
    ...input,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };
  const result = await getDB()
    .collection<OptionalId<Payment>>("payments")
    .insertOne(payment);
  return { ...payment, _id: result.insertedId };
}

export async function reserveOrderForPayment(
  orderId: ObjectId,
  buyerId: string,
  paymentId: ObjectId
): Promise<boolean> {
  const result = await getDB()
    .collection("orders")
    .updateOne(
      {
        _id: orderId,
        buyerId,
        paymentStatus: { $in: ["unpaid", "failed"] },
        status: { $in: ["pending", "confirmed"] },
        paymentSessionPending: { $exists: false },
      },
      {
        $set: { paymentSessionPending: paymentId, updatedAt: new Date() },
      }
    );
  return result.modifiedCount === 1;
}

export async function saveStripeSession(
  paymentId: ObjectId,
  stripeSessionId: string,
  stripePaymentIntentId?: string
): Promise<boolean> {
  const result = await getDB()
    .collection<Payment>("payments")
    .updateOne(
      { _id: paymentId, status: "pending" },
      {
        $set: {
          stripeSessionId,
          ...(stripePaymentIntentId ? { stripePaymentIntentId } : {}),
          updatedAt: new Date(),
        },
      }
    );
  return result.modifiedCount === 1;
}

export async function findPaymentById(
  id: ObjectId,
  buyerId: string
): Promise<Payment | null> {
  await ensureIndexes();
  return getDB()
    .collection<Payment>("payments")
    .findOne({ _id: id, buyerId });
}

export async function findPaymentForSession(
  paymentId: ObjectId,
  stripeSessionId: string
): Promise<Payment | null> {
  await ensureIndexes();
  return getDB().collection<Payment>("payments").findOne({
    _id: paymentId,
    $or: [
      { stripeSessionId },
      { stripeSessionId: { $exists: false } },
    ],
  });
}

export async function listBuyerPayments(
  buyerId: string,
  page: number,
  limit: number
): Promise<{ data: Payment[]; totalItems: number }> {
  await ensureIndexes();
  const payments = getDB().collection<Payment>("payments");
  const [totalItems, data] = await Promise.all([
    payments.countDocuments({ buyerId }),
    payments
      .find({ buyerId })
      .sort({ createdAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);
  return { data, totalItems };
}

export async function markPaymentCreationFailed(
  paymentId: ObjectId,
  orderId: ObjectId
): Promise<void> {
  await getDB()
    .collection<Payment>("payments")
    .updateOne(
      { _id: paymentId, status: "pending" },
      { $set: { status: "failed", updatedAt: new Date() } }
    );
  await getDB()
    .collection("orders")
    .updateOne(
      { _id: orderId, paymentSessionPending: paymentId },
      {
        $unset: { paymentSessionPending: "" },
        $set: { updatedAt: new Date() },
      }
    );
}

export async function completePayment(
  payment: Payment,
  stripeSessionId: string,
  paymentIntentId?: string
): Promise<boolean> {
  if (
    payment.stripeSessionId &&
    payment.stripeSessionId !== stripeSessionId
  ) {
    return false;
  }
  if (payment.status === "paid") return true;
  if (payment.status !== "pending") return false;

  const orders = getDB().collection("orders");
  const paidOrder = await orders.updateOne(
    {
      _id: payment.orderId,
      buyerId: payment.buyerId,
      status: { $in: ["pending", "confirmed"] },
      paymentStatus: { $in: ["unpaid", "failed"] },
      paymentSessionPending: payment._id,
    },
    {
      $set: { paymentStatus: "paid", updatedAt: new Date() },
      $unset: { paymentSessionPending: "" },
    }
  );
  if (paidOrder.modifiedCount !== 1) {
    const currentOrder = await orders.findOne({
      _id: payment.orderId,
      buyerId: payment.buyerId,
      paymentStatus: "paid",
    });
    if (!currentOrder) return false;
  }

  const result = await getDB()
    .collection<Payment>("payments")
    .updateOne(
      { _id: payment._id, status: "pending" },
      {
        $set: {
          status: "paid",
          stripeSessionId,
          ...(paymentIntentId ? { stripePaymentIntentId: paymentIntentId } : {}),
          updatedAt: new Date(),
        },
      }
    );
  if (result.modifiedCount === 1) return true;
  const currentPayment = await getDB()
    .collection<Payment>("payments")
    .findOne({ _id: payment._id, status: "paid" });
  return currentPayment !== null;
}

export async function failPayment(
  payment: Payment,
  status: "failed" | "expired",
  stripeSessionId?: string
): Promise<boolean> {
  if (
    stripeSessionId &&
    payment.stripeSessionId &&
    payment.stripeSessionId !== stripeSessionId
  ) {
    return false;
  }
  if (payment.status !== "pending") {
    return (
      payment.status === status ||
      payment.status === "paid" ||
      payment.status === "failed" ||
      payment.status === "expired"
    );
  }

  const orders = getDB().collection("orders");
  const orderResult = await orders.updateOne(
    {
      _id: payment.orderId,
      buyerId: payment.buyerId,
      paymentStatus: { $in: ["unpaid", "failed"] },
      paymentSessionPending: payment._id,
    },
    {
      $set: { paymentStatus: "failed", updatedAt: new Date() },
      $unset: { paymentSessionPending: "" },
    }
  );
  if (orderResult.modifiedCount !== 1) {
    const currentOrder = await orders.findOne({
      _id: payment.orderId,
      buyerId: payment.buyerId,
    });
    if (currentOrder?.paymentStatus === "paid") {
      await getDB()
        .collection<Payment>("payments")
        .updateOne(
          { _id: payment._id, status: "pending" },
          {
            $set: {
              status: "paid",
              ...(stripeSessionId ? { stripeSessionId } : {}),
              updatedAt: new Date(),
            },
          }
        );
      return true;
    }
    if (currentOrder?.paymentStatus !== "failed") return false;
  }

  const result = await getDB()
    .collection<Payment>("payments")
    .updateOne(
      { _id: payment._id, status: "pending" },
      {
        $set: {
          status,
          ...(stripeSessionId ? { stripeSessionId } : {}),
          updatedAt: new Date(),
        },
      }
    );
  if (result.modifiedCount === 1) return true;
  const currentPayment = await getDB()
    .collection<Payment>("payments")
    .findOne({ _id: payment._id });
  return (
    currentPayment?.status === status ||
    currentPayment?.status === "paid" ||
    currentPayment?.status === "failed" ||
    currentPayment?.status === "expired"
  );
}

export function isDuplicatePaymentKey(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === 11000
  );
}
