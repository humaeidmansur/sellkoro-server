import { ObjectId, type Document, type OptionalId } from "mongodb";
import { getDB } from "../../config/db.js";

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "processing"
  | "shipped"
  | "delivered"
  | "cancelled";
export type PaymentStatus = "unpaid" | "paid" | "failed" | "refunded";

export interface ShippingAddress {
  fullName: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  postalCode: string;
  country: string;
}

export interface Order {
  _id: ObjectId;
  buyerId: string;
  sellerId: string;
  listingId: ObjectId;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  shippingAddress: ShippingAddress;
  paymentSessionPending?: ObjectId;
  listingSnapshot: {
    title: string;
    image?: string;
    category?: string;
  };
  quantityInventory: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface OrderPage {
  data: Order[];
  totalItems: number;
}

export interface NewOrder {
  buyerId: string;
  sellerId: string;
  listingId: ObjectId;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  shippingAddress: ShippingAddress;
  listingSnapshot: Order["listingSnapshot"];
  quantityInventory: boolean;
}

let indexSetup: Promise<void> | undefined;

async function ensureIndexes(): Promise<void> {
  if (!indexSetup) {
    const orders = getDB().collection<Order>("orders");
    indexSetup = Promise.all([
      orders.createIndex(
        { buyerId: 1, createdAt: -1 },
        { name: "orders_buyer_createdAt" }
      ),
      orders.createIndex(
        { sellerId: 1, createdAt: -1 },
        { name: "orders_seller_createdAt" }
      ),
      orders.createIndex(
        { status: 1, createdAt: -1 },
        { name: "orders_status_createdAt" }
      ),
      orders.createIndex(
        { listingId: 1, status: 1 },
        { name: "orders_listing_status" }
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

function isApprovedListingFilter(): Document {
  return {
    $or: [
      { approvalStatus: "approved" },
      { listingStatus: "approved" },
      { status: "approved" },
      { isApproved: true },
    ],
  };
}

function listingSellerId(listing: Document): string | undefined {
  const sellerId = listing.sellerId;
  if (typeof sellerId === "string" && /^[0-9a-fA-F]{24}$/.test(sellerId)) {
    return sellerId;
  }
  if (sellerId instanceof ObjectId) return sellerId.toHexString();
  return undefined;
}

function sellerFilter(sellerId: string): Document {
  return {
    sellerId: {
      $in: /^[0-9a-fA-F]{24}$/.test(sellerId)
        ? [sellerId, new ObjectId(sellerId)]
        : [sellerId],
    },
  };
}

function listingSnapshot(listing: Document): Order["listingSnapshot"] {
  return {
    title: typeof listing.title === "string" ? listing.title : "Listing",
    ...(typeof listing.image === "string" ? { image: listing.image } : {}),
    ...(typeof listing.category === "string"
      ? { category: listing.category }
      : {}),
  };
}

export async function reserveListingAndCreateOrder(
  listingId: ObjectId,
  buyerId: string,
  quantity: number,
  shippingAddress: ShippingAddress
): Promise<Order | "not-found" | "own-listing" | "invalid-listing" | "unavailable"> {
  await ensureIndexes();
  const products = getDB().collection("products");
  const initialListing = await products.findOne({
    _id: listingId,
    ...isApprovedListingFilter(),
  });
  if (!initialListing) return "not-found";

  const sellerId = listingSellerId(initialListing);
  if (!sellerId || !Number.isFinite(initialListing.price) || initialListing.price <= 0) {
    return "invalid-listing";
  }
  if (sellerId === buyerId) return "own-listing";
  if (
    initialListing.quantity !== undefined &&
    (typeof initialListing.quantity !== "number" ||
      !Number.isInteger(initialListing.quantity) ||
      initialListing.quantity < quantity)
  ) {
    return "unavailable";
  }
  const quantityInventory = typeof initialListing.quantity === "number";
  if (!quantityInventory && quantity !== 1) return "unavailable";

  const unitPrice = Math.round((initialListing.price as number) * 100) / 100;
  const orderId = new ObjectId();
  const listingFilter: Document = {
    $and: [
      { _id: listingId },
      isApprovedListingFilter(),
      { orderReservationId: { $exists: false } },
      sellerFilter(sellerId),
      { price: unitPrice },
      ...(quantityInventory ? [{ quantity: { $gte: quantity } }] : []),
    ],
  };
  const reservationUpdate: Document = quantityInventory
    ? {
        $inc: { quantity: -quantity },
        $set: { orderReservationId: orderId },
      }
    : { $set: { orderReservationId: orderId } };

  const reservedListing = await products.findOneAndUpdate(
    listingFilter,
    reservationUpdate,
    { returnDocument: "before" }
  );
  if (!reservedListing) return "unavailable";

  const now = new Date();
  const order: Order = {
    _id: orderId,
    buyerId,
    sellerId,
    listingId,
    quantity,
    unitPrice,
    totalPrice: Math.round(unitPrice * quantity * 100) / 100,
    status: "pending",
    paymentStatus: "unpaid",
    shippingAddress,
    listingSnapshot: listingSnapshot(reservedListing),
    quantityInventory,
    createdAt: now,
    updatedAt: now,
  };

  try {
    await getDB()
      .collection<OptionalId<Order>>("orders")
      .insertOne(order);
    return order;
  } catch (error) {
    await releaseListingReservation(order, true).catch(() => {
      console.error("Could not release listing after order creation failure");
    });
    throw error;
  }
}

async function releaseListingReservation(
  order: Order,
  restoreQuantity: boolean
): Promise<void> {
  if (!restoreQuantity && !order.quantityInventory) {
    return;
  }

  const update: Document = {
    $unset: { orderReservationId: "" },
  };
  if (restoreQuantity && order.quantityInventory) {
    update.$inc = { quantity: order.quantity };
  }
  await getDB()
    .collection("products")
    .updateOne(
      { _id: order.listingId, orderReservationId: order._id },
      update
    );
}

export async function findOrderById(id: ObjectId): Promise<Order | null> {
  await ensureIndexes();
  return getDB().collection<Order>("orders").findOne({ _id: id });
}

export async function listOrders(
  filter: Partial<Pick<Order, "buyerId" | "sellerId">>,
  page: number,
  limit: number
): Promise<OrderPage> {
  await ensureIndexes();
  const orders = getDB().collection<Order>("orders");
  const [totalItems, data] = await Promise.all([
    orders.countDocuments(filter),
    orders
      .find(filter)
      .sort({ createdAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);
  return { data, totalItems };
}

export async function transitionOrderStatus(
  id: ObjectId,
  expectedStatus: OrderStatus,
  nextStatus: OrderStatus,
  ownership?: { buyerId?: string; sellerId?: string },
  preventPaymentSession = false
): Promise<Order | null> {
  await ensureIndexes();
  const result = await getDB()
    .collection<Order>("orders")
    .findOneAndUpdate(
      {
        _id: id,
        status: expectedStatus,
        ...ownership,
        ...(preventPaymentSession
          ? {
              paymentStatus: { $ne: "paid" },
              paymentSessionPending: { $exists: false },
            }
          : {}),
      },
      { $set: { status: nextStatus, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
  return result;
}

export async function releaseOrderListing(
  order: Order,
  restoreQuantity: boolean
): Promise<void> {
  await releaseListingReservation(order, restoreQuantity);
}
