import { ObjectId, type Document, type OptionalId } from "mongodb";
import { getDB } from "../../config/db.js";

export type ReviewStatus = "pending" | "approved" | "rejected" | "hidden";

export interface Review {
  _id: ObjectId;
  productId: ObjectId;
  orderId: ObjectId;
  buyerId: string;
  rating: number;
  text: string;
  status: ReviewStatus;
  moderatedBy?: string;
  moderatedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

interface NewReview {
  productId: ObjectId;
  orderId: ObjectId;
  buyerId: string;
  rating: number;
  text: string;
}

export interface ReviewPage {
  data: Review[];
  totalItems: number;
}

export interface PublicProductReviews {
  data: Review[];
  ratingCount: number;
  ratingAverage: number;
  distribution: { rating: number; count: number }[];
}

let indexSetup: Promise<void> | undefined;

async function ensureIndexes(): Promise<void> {
  if (!indexSetup) {
    const reviews = getDB().collection<Review>("reviews");
    indexSetup = Promise.all([
      reviews.createIndex(
        { orderId: 1 },
        { unique: true, name: "reviews_one_per_order" }
      ),
      reviews.createIndex(
        { productId: 1, status: 1, createdAt: -1 },
        { name: "reviews_product_status_createdAt" }
      ),
      reviews.createIndex(
        { buyerId: 1, createdAt: -1 },
        { name: "reviews_buyer_createdAt" }
      ),
      reviews.createIndex(
        { status: 1, createdAt: -1 },
        { name: "reviews_status_createdAt" }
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

export async function insertReview(input: NewReview): Promise<Review> {
  await ensureIndexes();
  const now = new Date();
  const review: OptionalId<Review> = {
    ...input,
    status: "pending",
    createdAt: now,
    updatedAt: now,
  };
  const result = await getDB()
    .collection<OptionalId<Review>>("reviews")
    .insertOne(review);
  return { ...review, _id: result.insertedId };
}

export async function listBuyerReviews(
  buyerId: string,
  page: number,
  limit: number
): Promise<ReviewPage> {
  await ensureIndexes();
  const reviews = getDB().collection<Review>("reviews");
  const [totalItems, data] = await Promise.all([
    reviews.countDocuments({ buyerId }),
    reviews
      .find({ buyerId })
      .sort({ createdAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);
  return { data, totalItems };
}

export async function listAdminReviews(
  status: ReviewStatus | undefined,
  page: number,
  limit: number
): Promise<ReviewPage> {
  await ensureIndexes();
  const filter = status ? { status } : {};
  const reviews = getDB().collection<Review>("reviews");
  const [totalItems, data] = await Promise.all([
    reviews.countDocuments(filter),
    reviews
      .find(filter, {
        projection: {
          buyerEmail: 0,
          email: 0,
          phone: 0,
          address: 0,
          identityDocument: 0,
          nid: 0,
        },
      })
      .sort({ createdAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);
  return { data, totalItems };
}

export async function getReviewById(id: ObjectId): Promise<Review | null> {
  await ensureIndexes();
  return getDB().collection<Review>("reviews").findOne({ _id: id });
}

export async function listPublicProductReviews(
  productId: ObjectId,
  page: number,
  limit: number
): Promise<PublicProductReviews> {
  await ensureIndexes();
  const reviews = getDB().collection<Review>("reviews");
  const [data, stats, ratingRows] = await Promise.all([
    reviews
      .find(
        { productId, status: "approved" },
        { projection: { buyerId: 0, moderatedBy: 0 } }
      )
      .sort({ createdAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
    reviews
      .aggregate<{ _id: null; ratingCount: number; ratingAverage: number }>([
        { $match: { productId, status: "approved" } },
        {
          $group: {
            _id: null,
            ratingCount: { $sum: 1 },
            ratingAverage: { $avg: "$rating" },
          },
        },
      ])
      .next(),
    reviews.aggregate<{ _id: number; count: number }>([
      { $match: { productId, status: "approved" } },
      { $group: { _id: "$rating", count: { $sum: 1 } } },
    ]).toArray(),
  ]);
  return {
    data,
    ratingCount: stats?.ratingCount ?? 0,
    ratingAverage: stats ? Math.round(stats.ratingAverage * 100) / 100 : 0,
    distribution: [1, 2, 3, 4, 5].map((rating) => ({
      rating,
      count: ratingRows.find((row) => row._id === rating)?.count ?? 0,
    })),
  };
}

export async function countPublicProductReviews(
  productId: ObjectId
): Promise<number> {
  await ensureIndexes();
  return getDB()
    .collection<Review>("reviews")
    .countDocuments({ productId, status: "approved" });
}

async function adjustProductRatingStats(
  productId: ObjectId,
  ratingTotalDelta: number,
  ratingCountDelta: number
): Promise<boolean> {
  if (ratingTotalDelta === 0 && ratingCountDelta === 0) return true;
  const ratingTotal = {
    $add: [{ $ifNull: ["$ratingTotal", 0] }, ratingTotalDelta],
  };
  const ratingCount = {
    $add: [{ $ifNull: ["$ratingCount", 0] }, ratingCountDelta],
  };
  const result = await getDB()
    .collection("products")
    .updateOne(
      { _id: productId },
      [
        {
          $set: {
            ratingTotal: { $max: [0, ratingTotal] },
            ratingCount: { $max: [0, ratingCount] },
            ratingAverage: {
              $cond: [
                { $gt: [ratingCount, 0] },
                {
                  $divide: [
                    { $max: [0, ratingTotal] },
                    { $max: [1, ratingCount] },
                  ],
                },
                0,
              ],
            },
            updatedAt: new Date(),
          },
        },
      ]
    );
  return result.matchedCount === 1;
}

export async function updateBuyerReview(
  id: ObjectId,
  buyerId: string,
  rating: number,
  text: string
): Promise<Review | null> {
  await ensureIndexes();
  const updatedAt = new Date();
  const existing = await getDB()
    .collection<Review>("reviews")
    .findOneAndUpdate(
      { _id: id, buyerId },
      { $set: { rating, text, updatedAt } },
      { returnDocument: "before" }
    );
  if (!existing) return null;
  if (existing.status === "approved") {
    try {
      if (
        !(await adjustProductRatingStats(
          existing.productId,
          rating - existing.rating,
          0
        ))
      ) {
        throw new Error("Product no longer exists");
      }
    } catch (error: unknown) {
      await getDB()
        .collection<Review>("reviews")
        .updateOne(
          { _id: id, buyerId, rating, text, updatedAt },
          {
            $set: {
              rating: existing.rating,
              text: existing.text,
              updatedAt: existing.updatedAt,
            },
          }
        );
      throw error;
    }
  }
  return {
    ...existing,
    rating,
    text,
    updatedAt,
  };
}

export async function deleteBuyerReview(
  id: ObjectId,
  buyerId: string
): Promise<Review | null> {
  await ensureIndexes();
  const review = await getDB()
    .collection<Review>("reviews")
    .findOneAndDelete({ _id: id, buyerId });
  if (!review) return null;
  if (review.status === "approved") {
    try {
      if (
        !(await adjustProductRatingStats(
          review.productId,
          -review.rating,
          -1
        ))
      ) {
        throw new Error("Product no longer exists");
      }
    } catch (error: unknown) {
      await getDB()
        .collection<Review>("reviews")
        .insertOne(review)
        .catch(() => {
          console.error("Could not restore a review after rating update failure");
        });
      throw error;
    }
  }
  return review;
}

export async function moderateReview(
  id: ObjectId,
  nextStatus: Exclude<ReviewStatus, "pending">,
  moderatorId: string
): Promise<Review | null> {
  await ensureIndexes();
  const now = new Date();
  const review = await getDB()
    .collection<Review>("reviews")
    .findOneAndUpdate(
      { _id: id, status: { $ne: nextStatus } },
      {
        $set: {
          status: nextStatus,
          moderatedBy: moderatorId,
          moderatedAt: now,
          updatedAt: now,
        },
      },
      { returnDocument: "before" }
    );
  if (!review) return null;

  const wasPublic = review.status === "approved";
  const isPublic = nextStatus === "approved";
  const totalDelta =
    (isPublic ? review.rating : 0) - (wasPublic ? review.rating : 0);
  const countDelta = Number(isPublic) - Number(wasPublic);
  if (totalDelta !== 0 || countDelta !== 0) {
    try {
      if (
        !(await adjustProductRatingStats(
          review.productId,
          totalDelta,
          countDelta
        ))
      ) {
        throw new Error("Product no longer exists");
      }
    } catch (error: unknown) {
      const restore: Document = {
        status: review.status,
        updatedAt: review.updatedAt,
      };
      if (review.moderatedBy !== undefined) {
        restore.moderatedBy = review.moderatedBy;
      }
      if (review.moderatedAt !== undefined) {
        restore.moderatedAt = review.moderatedAt;
      }
      await getDB()
        .collection<Review>("reviews")
        .updateOne(
          { _id: id, status: nextStatus, moderatedAt: now },
          {
            $set: restore,
            ...((review.moderatedBy === undefined ||
            review.moderatedAt === undefined)
              ? {
                  $unset: {
                    ...(review.moderatedBy === undefined
                      ? { moderatedBy: "" }
                      : {}),
                    ...(review.moderatedAt === undefined
                      ? { moderatedAt: "" }
                      : {}),
                  },
                }
              : {}),
          }
        );
      throw error;
    }
  }

  return {
    ...review,
    status: nextStatus,
    moderatedBy: moderatorId,
    moderatedAt: now,
    updatedAt: now,
  };
}

export async function findEligibleReviewOrder(
  orderId: ObjectId,
  buyerId: string
): Promise<Document | null> {
  return getDB().collection("orders").findOne({
    _id: orderId,
    buyerId,
    status: "delivered",
    paymentStatus: "paid",
  });
}

export function duplicateReviewKey(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === 11000
  );
}
