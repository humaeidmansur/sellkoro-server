import { ObjectId, type Document } from "mongodb";
import { getDB } from "../../config/db.js";

export interface AnalyticsRange {
  from?: Date;
  to?: Date;
}

export type TrendInterval = "day" | "week" | "month";

let indexSetup: Promise<void> | undefined;

async function ensureIndexes(): Promise<void> {
  if (!indexSetup) {
    const db = getDB();
    indexSetup = Promise.all([
      db.collection("orders").createIndex(
        { paymentStatus: 1, status: 1, createdAt: 1 },
        { name: "analytics_order_revenue_date" }
      ),
      db.collection("orders").createIndex(
        { sellerId: 1, paymentStatus: 1, createdAt: 1 },
        { name: "analytics_seller_revenue_date" }
      ),
      db.collection("products").createIndex(
        { sellerId: 1, approvalStatus: 1, createdAt: -1 },
        { name: "analytics_product_seller_status" }
      ),
      db.collection("user").createIndex(
        { role: 1, sellerStatus: 1, createdAt: 1 },
        { name: "analytics_user_role_createdAt" }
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

function createdAtFilter(range: AnalyticsRange): Document {
  const createdAt: Document = {};
  if (range.from) createdAt.$gte = range.from;
  if (range.to) createdAt.$lt = range.to;
  return Object.keys(createdAt).length > 0 ? { createdAt } : {};
}

function sellerValues(sellerId: string): (string | ObjectId)[] {
  return /^[0-9a-fA-F]{24}$/.test(sellerId)
    ? [sellerId, new ObjectId(sellerId)]
    : [sellerId];
}

function approvedListingFilter(): Document {
  return {
    $or: [
      { approvalStatus: "approved" },
      { listingStatus: "approved" },
      { status: "approved" },
    ],
  };
}

function pendingListingFilter(): Document {
  return {
    $and: [
      {
        $or: [
          { approvalStatus: "pending" },
          { listingStatus: "pending" },
          { status: "pending" },
        ],
      },
      {
        $nor: [
          { approvalStatus: "approved" },
          { listingStatus: "approved" },
          { status: "approved" },
          { approvalStatus: "rejected" },
          { listingStatus: "rejected" },
          { status: "rejected" },
        ],
      },
    ],
  };
}

function paidOrderFilter(range: AnalyticsRange, sellerId?: string): Document {
  return {
    paymentStatus: "paid",
    status: { $ne: "cancelled" },
    ...createdAtFilter(range),
    ...(sellerId ? { sellerId: { $in: sellerValues(sellerId) } } : {}),
  };
}

async function groupedOrdersByStatus(sellerId?: string): Promise<
  { status: string; count: number }[]
> {
  const match = sellerId ? { sellerId: { $in: sellerValues(sellerId) } } : {};
  const result = await getDB()
    .collection("orders")
    .aggregate<{ _id: string; count: number }>([
      { $match: match },
      { $group: { _id: "$status", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ])
    .toArray();
  return result.map(({ _id, count }) => ({ status: _id, count }));
}

async function revenueSummary(
  range: AnalyticsRange,
  sellerId?: string
): Promise<{ revenue: number; paidOrders: number }> {
  const summary = await getDB()
    .collection("orders")
    .aggregate<{ revenue: number; paidOrders: number }>([
      { $match: paidOrderFilter(range, sellerId) },
      {
        $group: {
          _id: null,
          revenue: { $sum: "$totalPrice" },
          paidOrders: { $sum: 1 },
        },
      },
    ])
    .next();
  return {
    revenue: Math.round((summary?.revenue ?? 0) * 100) / 100,
    paidOrders: summary?.paidOrders ?? 0,
  };
}

async function revenueTrend(
  range: AnalyticsRange,
  interval: TrendInterval,
  sellerId?: string
): Promise<{ date: string; revenue: number; orders: number }[]> {
  const rows = await getDB()
    .collection("orders")
    .aggregate<{
      _id: Date;
      revenue: number;
      orders: number;
    }>([
      { $match: paidOrderFilter(range, sellerId) },
      {
        $group: {
          _id: {
            $dateTrunc: {
              date: "$createdAt",
              unit: interval,
              timezone: "UTC",
            },
          },
          revenue: { $sum: "$totalPrice" },
          orders: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ])
    .toArray();
  return rows.map((row) => ({
    date: row._id.toISOString(),
    revenue: Math.round(row.revenue * 100) / 100,
    orders: row.orders,
  }));
}

async function topSellingProducts(
  range: AnalyticsRange,
  sellerId?: string,
  limit = 10
): Promise<Document[]> {
  return getDB()
    .collection("orders")
    .aggregate([
      { $match: paidOrderFilter(range, sellerId) },
      {
        $group: {
          _id: "$listingId",
          title: { $first: "$listingSnapshot.title" },
          category: { $first: "$listingSnapshot.category" },
          orderCount: { $sum: 1 },
          quantitySold: { $sum: "$quantity" },
          revenue: { $sum: "$totalPrice" },
        },
      },
      { $sort: { revenue: -1, orderCount: -1 } },
      { $limit: limit },
      {
        $project: {
          _id: 0,
          productId: "$_id",
          title: { $ifNull: ["$title", "Listing"] },
          category: { $ifNull: ["$category", "Uncategorized"] },
          orderCount: 1,
          quantitySold: 1,
          revenue: { $round: ["$revenue", 2] },
        },
      },
    ])
    .toArray();
}

async function categoryDistribution(): Promise<Document[]> {
  return getDB()
    .collection("products")
    .aggregate([
      { $match: approvedListingFilter() },
      {
        $group: {
          _id: {
            $ifNull: [
              "$category",
              { $ifNull: ["$categorySlug", "Uncategorized"] },
            ],
          },
          listings: { $sum: 1 },
        },
      },
      { $sort: { listings: -1, _id: 1 } },
      {
        $project: {
          _id: 0,
          category: "$_id",
          listings: 1,
        },
      },
    ])
    .toArray();
}

async function recentActivity(): Promise<Document[]> {
  const [products, orders] = await Promise.all([
    getDB()
      .collection("products")
      .find(
        {},
        {
          projection: {
            title: 1,
            status: 1,
            approvalStatus: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(8)
      .toArray(),
    getDB()
      .collection("orders")
      .find(
        {},
        {
          projection: {
            status: 1,
            paymentStatus: 1,
            totalPrice: 1,
            listingSnapshot: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(8)
      .toArray(),
  ]);
  return [
    ...products.map((product) => ({
      id: product._id.toHexString(),
      type: "listing",
      title: product.title ?? "Listing",
      status: product.approvalStatus ?? product.status ?? "unknown",
      createdAt: product.createdAt,
    })),
    ...orders.map((order) => ({
      id: order._id.toHexString(),
      type: "order",
      title: order.listingSnapshot?.title ?? "Order",
      status: order.status,
      paymentStatus: order.paymentStatus,
      createdAt: order.createdAt,
    })),
  ]
    .sort(
      (left, right) =>
        new Date(right.createdAt).getTime() -
        new Date(left.createdAt).getTime()
    )
    .slice(0, 10);
}

export async function getAdminOverview(range: AnalyticsRange) {
  await ensureIndexes();
  const db = getDB();
  const [
    totalUsers,
    approvedSellers,
    totalListings,
    pendingListings,
    totalOrders,
    ordersByStatus,
    revenue,
    topProducts,
    categories,
    activity,
  ] = await Promise.all([
    db.collection("user").countDocuments({}),
    db.collection("user").countDocuments({
      role: "seller",
      sellerStatus: "approved",
    }),
    db.collection("products").countDocuments({}),
    db.collection("products").countDocuments(pendingListingFilter()),
    db.collection("orders").countDocuments(createdAtFilter(range)),
    groupedOrdersByStatus(),
    revenueSummary(range),
    topSellingProducts(range),
    categoryDistribution(),
    recentActivity(),
  ]);
  return {
    totalUsers,
    approvedSellers,
    totalListings,
    pendingListings,
    totalOrders,
    ordersByStatus,
    successfulRevenue: revenue.revenue,
    paidOrders: revenue.paidOrders,
    topSellingProducts: topProducts,
    categoryDistribution: categories,
    recentActivity: activity,
  };
}

export async function getAdminSales(
  range: AnalyticsRange,
  interval: TrendInterval
) {
  await ensureIndexes();
  const [summary, trend, ordersByStatus] = await Promise.all([
    revenueSummary(range),
    revenueTrend(range, interval),
    groupedOrdersByStatus(),
  ]);
  return {
    successfulRevenue: summary.revenue,
    paidOrders: summary.paidOrders,
    ordersByStatus,
    trend: await trend,
  };
}

export async function getAdminUsers(
  range: AnalyticsRange,
  interval: TrendInterval
) {
  await ensureIndexes();
  const userFilter = createdAtFilter(range);
  const [totalUsers, approvedSellers, roleCounts, registrations] =
    await Promise.all([
      getDB().collection("user").countDocuments(userFilter),
      getDB()
        .collection("user")
        .countDocuments({
          ...userFilter,
          role: "seller",
          sellerStatus: "approved",
        }),
      getDB()
        .collection("user")
        .aggregate([
          { $match: userFilter },
          { $group: { _id: "$role", count: { $sum: 1 } } },
          { $sort: { _id: 1 } },
          { $project: { _id: 0, role: "$_id", count: 1 } },
        ])
        .toArray(),
      getDB()
        .collection("user")
        .aggregate([
          { $match: userFilter },
          {
            $group: {
              _id: {
                $dateTrunc: {
                  date: "$createdAt",
                  unit: interval,
                  timezone: "UTC",
                },
              },
              registrations: { $sum: 1 },
            },
          },
          { $sort: { _id: 1 } },
          {
            $project: {
              _id: 0,
              date: "$_id",
              registrations: 1,
            },
          },
        ])
        .toArray(),
    ]);
  return {
    totalUsers,
    approvedSellers,
    roles: roleCounts,
    registrations: registrations.map((row) => ({
      date: row.date.toISOString(),
      registrations: row.registrations,
    })),
  };
}

export async function getAdminProducts(range: AnalyticsRange) {
  await ensureIndexes();
  const [statusCounts, categories, topProducts] = await Promise.all([
    getDB()
      .collection("products")
      .aggregate([
        { $match: createdAtFilter(range) },
        {
          $group: {
            _id: {
              $ifNull: [
                "$approvalStatus",
                { $ifNull: ["$listingStatus", { $ifNull: ["$status", "unknown"] }] },
              ],
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, status: "$_id", count: 1 } },
      ])
      .toArray(),
    categoryDistribution(),
    topSellingProducts(range),
  ]);
  return {
    listingsByStatus: statusCounts,
    categoryDistribution: categories,
    topSellingProducts: topProducts,
  };
}

export async function getSellerOverview(
  sellerId: string,
  range: AnalyticsRange
) {
  await ensureIndexes();
  const owner = { sellerId: { $in: sellerValues(sellerId) } };
  const products = getDB().collection("products");
  const orders = getDB().collection("orders");
  const [totalListings, activeListings, pendingListings, totalOrders, statuses, revenue] =
    await Promise.all([
      products.countDocuments(owner),
      products.countDocuments({ $and: [owner, approvedListingFilter()] }),
      products.countDocuments({ $and: [owner, pendingListingFilter()] }),
      orders.countDocuments({ sellerId: { $in: sellerValues(sellerId) }, ...createdAtFilter(range) }),
      groupedOrdersByStatus(sellerId),
      revenueSummary(range, sellerId),
    ]);
  return {
    totalListings,
    activeListings,
    pendingListings,
    totalOrders,
    ordersByStatus: statuses,
    successfulRevenue: revenue.revenue,
    paidOrders: revenue.paidOrders,
  };
}

export async function getSellerSales(
  sellerId: string,
  range: AnalyticsRange,
  interval: TrendInterval
) {
  await ensureIndexes();
  const [summary, trend] = await Promise.all([
    revenueSummary(range, sellerId),
    revenueTrend(range, interval, sellerId),
  ]);
  return {
    successfulRevenue: summary.revenue,
    paidOrders: summary.paidOrders,
    trend,
  };
}

export async function getSellerProducts(
  sellerId: string,
  range: AnalyticsRange
) {
  await ensureIndexes();
  const products = getDB().collection("products");
  const owner = { sellerId: { $in: sellerValues(sellerId) } };
  const [listingsByStatus, bestPerformingProducts] = await Promise.all([
    products
      .aggregate([
        { $match: { $and: [owner, createdAtFilter(range)] } },
        {
          $group: {
            _id: {
              $ifNull: [
                "$approvalStatus",
                { $ifNull: ["$listingStatus", { $ifNull: ["$status", "unknown"] }] },
              ],
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, status: "$_id", count: 1 } },
      ])
      .toArray(),
    topSellingProducts(range, sellerId),
  ]);
  return { listingsByStatus, bestPerformingProducts };
}
