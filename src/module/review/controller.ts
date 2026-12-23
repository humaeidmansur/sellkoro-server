import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getProductByIdFromDB } from "../product/model.js";
import {
  deleteBuyerReview,
  duplicateReviewKey,
  findEligibleReviewOrder,
  getReviewById,
  insertReview,
  listAdminReviews,
  listBuyerReviews,
  listPublicProductReviews,
  moderateReview,
  updateBuyerReview,
  type Review,
  type ReviewStatus,
} from "./model.js";

const REVIEW_PAGE_LIMIT = 100;
const DEFAULT_REVIEW_LIMIT = 20;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isObjectId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);
}

function userId(req: Request): string | undefined {
  return isObjectId(req.user?.sub) ? req.user.sub : undefined;
}

function parseId(value: unknown): ObjectId | undefined {
  return isObjectId(value) ? new ObjectId(value) : undefined;
}

function publicReview(review: Review) {
  return {
    id: review._id.toHexString(),
    productId: review.productId.toHexString(),
    rating: review.rating,
    text: review.text,
    verifiedPurchase: true,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

function privateReview(review: Review) {
  return {
    id: review._id.toHexString(),
    productId: review.productId.toHexString(),
    orderId: review.orderId.toHexString(),
    buyerId: review.buyerId,
    rating: review.rating,
    text: review.text,
    verifiedPurchase: true,
    status: review.status,
    moderatedBy: review.moderatedBy,
    moderatedAt: review.moderatedAt,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

function parsePagination(
  req: Request
): { page: number; limit: number } | undefined {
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
    rawLimit === undefined ? DEFAULT_REVIEW_LIMIT : Number(rawLimit);
  if (
    !Number.isSafeInteger(page) ||
    !Number.isSafeInteger(limit) ||
    page < 1 ||
    page > 100_000 ||
    limit < 1 ||
    limit > REVIEW_PAGE_LIMIT
  ) {
    return undefined;
  }
  return { page, limit };
}

export async function createReview(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = userId(req);
  if (!buyerId) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated buyer is required",
    });
    return;
  }
  if (
    !isRecord(req.body) ||
    Object.keys(req.body).some(
      (key) => !["orderId", "rating", "text"].includes(key)
    )
  ) {
    res.status(400).json({
      success: false,
      message: "Review requires orderId, rating, and text",
    });
    return;
  }
  if (!isObjectId(req.body.orderId)) {
    res.status(400).json({ success: false, message: "Invalid order ID" });
    return;
  }
  if (
    typeof req.body.rating !== "number" ||
    !Number.isInteger(req.body.rating) ||
    req.body.rating < 1 ||
    req.body.rating > 5
  ) {
    res.status(400).json({
      success: false,
      message: "Rating must be an integer from 1 to 5",
    });
    return;
  }
  if (
    typeof req.body.text !== "string" ||
    req.body.text.trim().length < 3 ||
    req.body.text.trim().length > 2000
  ) {
    res.status(400).json({
      success: false,
      message: "Review text must be between 3 and 2000 characters",
    });
    return;
  }

  try {
    const orderId = new ObjectId(req.body.orderId);
    const order = await findEligibleReviewOrder(orderId, buyerId);
    if (!order) {
      res.status(403).json({
        success: false,
        message: "A delivered and paid order is required to review a product",
      });
      return;
    }
    if (!(order.listingId instanceof ObjectId)) {
      res.status(409).json({
        success: false,
        message: "Order does not contain a valid product reference",
      });
      return;
    }
    if (!(await getProductByIdFromDB(order.listingId.toHexString()))) {
      res.status(404).json({
        success: false,
        message: "The reviewed product no longer exists",
      });
      return;
    }
    const review = await insertReview({
      productId: order.listingId,
      orderId,
      buyerId,
      rating: req.body.rating,
      text: req.body.text.trim(),
    });
    res.status(201).json({
      success: true,
      message: "Review submitted for moderation",
      data: privateReview(review),
    });
  } catch (error: unknown) {
    if (duplicateReviewKey(error)) {
      res.status(409).json({
        success: false,
        message: "A review already exists for this purchase",
      });
      return;
    }
    console.error("Review creation failed");
    res.status(500).json({
      success: false,
      message: "Could not submit review",
    });
  }
}

export async function getProductReviews(
  req: Request,
  res: Response
): Promise<void> {
  const productId = parseId(req.params.productId);
  const pagination = parsePagination(req);
  if (!productId) {
    res.status(400).json({ success: false, message: "Invalid product ID" });
    return;
  }
  if (!pagination) {
    res.status(400).json({ success: false, message: "Invalid pagination values" });
    return;
  }
  try {
    const result = await listPublicProductReviews(
      productId,
      pagination.page,
      pagination.limit
    );
    res.status(200).json({
      success: true,
      data: result.data.map(publicReview),
      rating: {
        count: result.ratingCount,
        average: result.ratingAverage,
        distribution: result.distribution,
      },
      pagination: {
        ...pagination,
        totalItems: result.ratingCount,
        totalPages: Math.ceil(result.ratingCount / pagination.limit),
      },
    });
  } catch {
    console.error("Public product reviews lookup failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve reviews",
    });
  }
}

export async function getMyReviews(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = userId(req);
  const pagination = parsePagination(req);
  if (!buyerId) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated buyer is required",
    });
    return;
  }
  if (!pagination) {
    res.status(400).json({ success: false, message: "Invalid pagination values" });
    return;
  }
  try {
    const result = await listBuyerReviews(
      buyerId,
      pagination.page,
      pagination.limit
    );
    res.status(200).json({
      success: true,
      data: result.data.map(privateReview),
      pagination: {
        ...pagination,
        totalItems: result.totalItems,
        totalPages: Math.ceil(result.totalItems / pagination.limit),
      },
    });
  } catch {
    console.error("Buyer reviews lookup failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve reviews",
    });
  }
}

export async function updateReview(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = userId(req);
  const id = parseId(req.params.id);
  if (!buyerId) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated buyer is required",
    });
    return;
  }
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid review ID" });
    return;
  }
  if (
    !isRecord(req.body) ||
    Object.keys(req.body).some((key) => !["rating", "text"].includes(key))
  ) {
    res.status(400).json({
      success: false,
      message: "Review update requires rating and text",
    });
    return;
  }
  if (
    typeof req.body.rating !== "number" ||
    !Number.isInteger(req.body.rating) ||
    req.body.rating < 1 ||
    req.body.rating > 5 ||
    typeof req.body.text !== "string" ||
    req.body.text.trim().length < 3 ||
    req.body.text.trim().length > 2000
  ) {
    res.status(400).json({
      success: false,
      message: "Rating or review text is invalid",
    });
    return;
  }
  try {
    const review = await updateBuyerReview(
      id,
      buyerId,
      req.body.rating,
      req.body.text.trim()
    );
    if (!review) {
      res.status(404).json({ success: false, message: "Review not found" });
      return;
    }
    res.status(200).json({
      success: true,
      message: "Review updated",
      data: privateReview(review),
    });
  } catch {
    console.error("Review update failed");
    res.status(500).json({
      success: false,
      message: "Could not update review",
    });
  }
}

export async function deleteReview(
  req: Request,
  res: Response
): Promise<void> {
  const buyerId = userId(req);
  const id = parseId(req.params.id);
  if (!buyerId) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated buyer is required",
    });
    return;
  }
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid review ID" });
    return;
  }
  try {
    const review = await deleteBuyerReview(id, buyerId);
    if (!review) {
      res.status(404).json({ success: false, message: "Review not found" });
      return;
    }
    res.status(200).json({
      success: true,
      message: "Review deleted",
      data: { id: review._id.toHexString() },
    });
  } catch {
    console.error("Review deletion failed");
    res.status(500).json({
      success: false,
      message: "Could not delete review",
    });
  }
}

export async function getAdminReviews(
  req: Request,
  res: Response
): Promise<void> {
  const pagination = parsePagination(req);
  const rawStatus = req.query.status;
  const statuses: ReviewStatus[] = ["pending", "approved", "rejected", "hidden"];
  if (
    !pagination ||
    (rawStatus !== undefined &&
      (typeof rawStatus !== "string" ||
        !statuses.includes(rawStatus as ReviewStatus)))
  ) {
    res.status(400).json({
      success: false,
      message: "Invalid status or pagination values",
    });
    return;
  }
  try {
    const result = await listAdminReviews(
      rawStatus as ReviewStatus | undefined,
      pagination.page,
      pagination.limit
    );
    res.status(200).json({
      success: true,
      data: result.data.map(privateReview),
      pagination: {
        ...pagination,
        totalItems: result.totalItems,
        totalPages: Math.ceil(result.totalItems / pagination.limit),
      },
    });
  } catch {
    console.error("Admin reviews lookup failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve reviews",
    });
  }
}

export async function updateReviewStatus(
  req: Request,
  res: Response
): Promise<void> {
  const moderatorId = userId(req);
  const id = parseId(req.params.id);
  if (!moderatorId) {
    res.status(401).json({
      success: false,
      message: "A valid authenticated admin is required",
    });
    return;
  }
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid review ID" });
    return;
  }
  const target = isRecord(req.body) ? req.body.status : undefined;
  const allowed: ReviewStatus[] = ["approved", "rejected", "hidden"];
  if (
    !isRecord(req.body) ||
    Object.keys(req.body).some((key) => key !== "status") ||
    typeof target !== "string" ||
    !allowed.includes(target as ReviewStatus)
  ) {
    res.status(400).json({
      success: false,
      message: "Status must be approved, rejected, or hidden",
    });
    return;
  }
  try {
    const review = await moderateReview(
      id,
      target as Exclude<ReviewStatus, "pending">,
      moderatorId
    );
    if (!review) {
      const current = await getReviewById(id);
      res.status(current ? 409 : 404).json({
        success: false,
        message: current
          ? "Review already has this status"
          : "Review not found",
      });
      return;
    }
    res.status(200).json({
      success: true,
      message: "Review status updated",
      data: privateReview(review),
    });
  } catch {
    console.error("Review moderation failed");
    res.status(500).json({
      success: false,
      message: "Could not moderate review",
    });
  }
}
