import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import {
  findOrderById,
  listOrders,
  releaseOrderListing,
  reserveListingAndCreateOrder,
  transitionOrderStatus,
  type Order,
  type OrderStatus,
  type ShippingAddress,
} from "./model.js";

const ORDER_LIMIT = 100;
const DEFAULT_ORDER_LIMIT = 25;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isObjectId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);
}

function getUserId(req: Request): string | undefined {
  return isObjectId(req.user?.sub) ? req.user.sub : undefined;
}

function parseOrderId(value: unknown): ObjectId | undefined {
  return isObjectId(value) ? new ObjectId(value) : undefined;
}

function normalizeOrder(order: Order) {
  const {
    _id,
    listingId,
    quantityInventory: _quantityInventory,
    paymentSessionPending: _paymentSessionPending,
    ...data
  } = order;
  return {
    ...data,
    id: _id.toHexString(),
    listingId: listingId.toHexString(),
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
  const limit =
    rawLimit === undefined ? DEFAULT_ORDER_LIMIT : Number(rawLimit);
  if (
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger(limit) ||
    page < 1 ||
    page > 100_000 ||
    limit < 1 ||
    limit > ORDER_LIMIT
  ) {
    return undefined;
  }
  return { page, limit };
}

function validateShippingAddress(value: unknown): ShippingAddress | undefined {
  if (!isRecord(value)) return undefined;
  const fields = [
    "fullName",
    "phone",
    "line1",
    "line2",
    "city",
    "postalCode",
    "country",
  ];
  if (Object.keys(value).some((key) => !fields.includes(key))) return undefined;

  const required = ["fullName", "phone", "line1", "city", "postalCode", "country"];
  if (
    required.some(
      (field) =>
        typeof value[field] !== "string" ||
        (value[field] as string).trim().length === 0 ||
        (value[field] as string).trim().length > 160
    ) ||
    (value.line2 !== undefined &&
      (typeof value.line2 !== "string" || value.line2.trim().length > 160))
  ) {
    return undefined;
  }

  return {
    fullName: (value.fullName as string).trim(),
    phone: (value.phone as string).trim(),
    line1: (value.line1 as string).trim(),
    ...(typeof value.line2 === "string" && value.line2.trim()
      ? { line2: value.line2.trim() }
      : {}),
    city: (value.city as string).trim(),
    postalCode: (value.postalCode as string).trim(),
    country: (value.country as string).trim(),
  };
}

function sendOrderPage(
  res: Response,
  data: Order[],
  page: number,
  limit: number,
  totalItems: number
): void {
  res.status(200).json({
    success: true,
    data: data.map(normalizeOrder),
    pagination: {
      page,
      limit,
      totalItems,
      totalPages: Math.ceil(totalItems / limit),
    },
  });
}

export async function createOrder(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = getUserId(req);
  if (!buyerId) {
    res.status(401).json({ success: false, message: "Invalid authenticated user" });
    return;
  }
  if (!isRecord(req.body)) {
    res.status(400).json({ success: false, message: "Order data is required" });
    return;
  }

  const allowedFields = new Set(["listingId", "quantity", "shippingAddress"]);
  if (Object.keys(req.body).some((key) => !allowedFields.has(key))) {
    res.status(400).json({
      success: false,
      message: "Order contains unsupported fields",
    });
    return;
  }
  if (!isObjectId(req.body.listingId)) {
    res.status(400).json({ success: false, message: "Invalid listing ID" });
    return;
  }
  if (
    typeof req.body.quantity !== "number" ||
    !Number.isInteger(req.body.quantity) ||
    req.body.quantity < 1 ||
    req.body.quantity > 100
  ) {
    res.status(400).json({
      success: false,
      message: "Quantity must be an integer between 1 and 100",
    });
    return;
  }
  const shippingAddress = validateShippingAddress(req.body.shippingAddress);
  if (!shippingAddress) {
    res.status(400).json({
      success: false,
      message: "A valid shipping address is required",
    });
    return;
  }

  try {
    const result = await reserveListingAndCreateOrder(
      new ObjectId(req.body.listingId),
      buyerId,
      req.body.quantity,
      shippingAddress
    );
    if (result === "not-found") {
      res.status(404).json({
        success: false,
        message: "Approved listing not found",
      });
      return;
    }
    if (result === "own-listing") {
      res.status(403).json({
        success: false,
        message: "You cannot order your own listing",
      });
      return;
    }
    if (result === "invalid-listing") {
      res.status(409).json({
        success: false,
        message: "Listing is not eligible for ordering",
      });
      return;
    }
    if (result === "unavailable") {
      res.status(409).json({
        success: false,
        message: "Listing is unavailable or has insufficient quantity",
      });
      return;
    }

    res.status(201).json({
      success: true,
      message: "Order created; payment is still unpaid",
      data: normalizeOrder(result),
    });
  } catch {
    console.error("Order creation failed");
    res.status(500).json({
      success: false,
      message: "Could not create order",
    });
  }
}

export async function getMyOrders(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = getUserId(req);
  const pagination = parsePage(req);
  if (!buyerId) {
    res.status(401).json({ success: false, message: "Invalid authenticated user" });
    return;
  }
  if (!pagination) {
    res.status(400).json({ success: false, message: "Invalid pagination values" });
    return;
  }
  try {
    const result = await listOrders({ buyerId }, pagination.page, pagination.limit);
    sendOrderPage(res, result.data, pagination.page, pagination.limit, result.totalItems);
  } catch {
    console.error("Buyer order lookup failed");
    res.status(500).json({ success: false, message: "Could not retrieve orders" });
  }
}

export async function getBuyerOrder(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = getUserId(req);
  const id = parseOrderId(req.params.id);
  if (!buyerId) {
    res.status(401).json({ success: false, message: "Invalid authenticated user" });
    return;
  }
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid order ID" });
    return;
  }
  try {
    const order = await findOrderById(id);
    if (!order || order.buyerId !== buyerId) {
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }
    res.status(200).json({ success: true, data: normalizeOrder(order) });
  } catch {
    console.error("Buyer order detail lookup failed");
    res.status(500).json({ success: false, message: "Could not retrieve order" });
  }
}

export async function cancelOrder(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = getUserId(req);
  const id = parseOrderId(req.params.id);
  if (!buyerId) {
    res.status(401).json({ success: false, message: "Invalid authenticated user" });
    return;
  }
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid order ID" });
    return;
  }

  try {
    const current = await findOrderById(id);
    if (!current || current.buyerId !== buyerId) {
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }
    if (current.status !== "pending" && current.status !== "confirmed") {
      res.status(409).json({
        success: false,
        message: "Order can no longer be cancelled",
      });
      return;
    }
    if (current.paymentStatus === "paid" || current.paymentSessionPending) {
      res.status(409).json({
        success: false,
        message: "Order cannot be cancelled while payment is being processed",
      });
      return;
    }
    const cancelled = await transitionOrderStatus(
      id,
      current.status,
      "cancelled",
      { buyerId },
      true
    );
    if (!cancelled) {
      res.status(409).json({
        success: false,
        message: "Order status changed; refresh and retry",
      });
      return;
    }
    await releaseOrderListing(cancelled, true);
    res.status(200).json({
      success: true,
      message: "Order cancelled",
      data: normalizeOrder(cancelled),
    });
  } catch {
    console.error("Order cancellation failed");
    res.status(500).json({ success: false, message: "Could not cancel order" });
  }
}

export async function getSellerOrders(
  req: Request,
  res: Response
): Promise<void> {
  const sellerId = getUserId(req);
  const pagination = parsePage(req);
  if (!sellerId) {
    res.status(401).json({ success: false, message: "Invalid authenticated user" });
    return;
  }
  if (!pagination) {
    res.status(400).json({ success: false, message: "Invalid pagination values" });
    return;
  }
  try {
    const result = await listOrders({ sellerId }, pagination.page, pagination.limit);
    sendOrderPage(res, result.data, pagination.page, pagination.limit, result.totalItems);
  } catch {
    console.error("Seller order lookup failed");
    res.status(500).json({ success: false, message: "Could not retrieve orders" });
  }
}

export async function updateSellerOrderStatus(
  req: Request,
  res: Response
): Promise<void> {
  const sellerId = getUserId(req);
  const id = parseOrderId(req.params.id);
  if (!sellerId) {
    res.status(401).json({ success: false, message: "Invalid authenticated user" });
    return;
  }
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid order ID" });
    return;
  }
  if (!isRecord(req.body) || Object.keys(req.body).some((key) => key !== "status")) {
    res.status(400).json({ success: false, message: "Invalid order status update" });
    return;
  }
  const target = req.body.status;
  const allowedTransitions: Partial<Record<OrderStatus, OrderStatus>> = {
    pending: "confirmed",
    confirmed: "processing",
    processing: "shipped",
    shipped: "delivered",
  };
  if (
    typeof target !== "string" ||
    !Object.values(allowedTransitions).includes(target as OrderStatus)
  ) {
    res.status(400).json({ success: false, message: "Invalid order status" });
    return;
  }

  try {
    const current = await findOrderById(id);
    if (!current || current.sellerId !== sellerId) {
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }
    if (allowedTransitions[current.status] !== target) {
      res.status(409).json({
        success: false,
        message: "Invalid order status transition",
      });
      return;
    }
    if (current.paymentStatus !== "paid") {
      res.status(409).json({
        success: false,
        message: "Payment must be confirmed before order fulfillment",
      });
      return;
    }
    const updated = await transitionOrderStatus(
      id,
      current.status,
      target as OrderStatus,
      { sellerId }
    );
    if (!updated) {
      res.status(409).json({
        success: false,
        message: "Order status changed; refresh and retry",
      });
      return;
    }
    if (updated.status === "delivered") {
      await releaseOrderListing(updated, false);
    }
    res.status(200).json({
      success: true,
      message: "Order status updated",
      data: normalizeOrder(updated),
    });
  } catch {
    console.error("Seller order status update failed");
    res.status(500).json({
      success: false,
      message: "Could not update order status",
    });
  }
}

export async function getAdminOrders(
  req: Request,
  res: Response
): Promise<void> {
  const pagination = parsePage(req);
  if (!pagination) {
    res.status(400).json({ success: false, message: "Invalid pagination values" });
    return;
  }
  try {
    const result = await listOrders({}, pagination.page, pagination.limit);
    sendOrderPage(res, result.data, pagination.page, pagination.limit, result.totalItems);
  } catch {
    console.error("Admin order lookup failed");
    res.status(500).json({ success: false, message: "Could not retrieve orders" });
  }
}

export async function getAdminOrder(
  req: Request,
  res: Response
): Promise<void> {
  const id = parseOrderId(req.params.id);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid order ID" });
    return;
  }
  try {
    const order = await findOrderById(id);
    if (!order) {
      res.status(404).json({ success: false, message: "Order not found" });
      return;
    }
    res.status(200).json({ success: true, data: normalizeOrder(order) });
  } catch {
    console.error("Admin order detail lookup failed");
    res.status(500).json({ success: false, message: "Could not retrieve order" });
  }
}
