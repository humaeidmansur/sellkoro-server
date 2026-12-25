import { ObjectId, type Document, type Filter } from "mongodb";
import { getDB } from "../../config/db.js";
import { publicProductProjection, sellerProductProjection } from "./public-fields.js";

function productCollection() {
  return getDB().collection("products");
}

export interface PublicProductQuery {
  search?: string;
  category?: string;
  minPrice?: number;
  maxPrice?: number;
  condition?: string;
  location?: string;
  sortBy: "price" | "createdAt" | "title" | "condition" | "location";
  order: "asc" | "desc";
  page: number;
  limit: number;
  featured?: boolean;
  /** Used by the public featured endpoint to fill a shortfall with other approved, in-stock listings. */
  backfillFeatured?: boolean;
}

export interface PublicProductPage {
  data: Document[];
  totalItems: number;
}

export interface ProductData {
  [key: string]: unknown;
}

export interface ProductUpdateData {
  [key: string]: unknown;
}

export type ListingModerationStatus = "pending" | "approved" | "rejected";

export interface AdminProductPage {
  data: Document[];
  totalItems: number;
}

function moderationStatusFilter(status: ListingModerationStatus): Filter<Document> {
  const fields = ["approvalStatus", "listingStatus", "status"];
  return {
    $and: [
      {
        $or: fields.map((field) => ({ [field]: status })),
      },
      ...(status === "pending"
        ? [
            {
              $nor: fields.flatMap((field) => [
                { [field]: "approved" },
                { [field]: "rejected" },
              ]),
            },
          ]
        : []),
    ],
  };
}

export function createProductInDB(productData: ProductData) {
  return productCollection().insertOne(productData);
}

export function getAllProductsFromDB() {
  return productCollection().find().sort({ createdAt: -1 }).toArray();
}

let publicIndexSetup: Promise<void> | undefined;

async function ensurePublicIndexes(): Promise<void> {
  if (!publicIndexSetup) {
    publicIndexSetup = Promise.all([
      productCollection().createIndex(
        { approvalStatus: 1, createdAt: -1 },
        { name: "products_approval_createdAt" }
      ),
      productCollection().createIndex(
        { status: 1, createdAt: -1 },
        { name: "products_status_createdAt" }
      ),
      productCollection().createIndex(
        { approvalStatus: 1, featured: 1, createdAt: -1 },
        { name: "products_approval_featured_createdAt" }
      ),
      productCollection().createIndex(
        { status: 1, isFeatured: 1, createdAt: -1 },
        { name: "products_status_isFeatured_createdAt" }
      ),
      productCollection().createIndex(
        { approvalStatus: 1, category: 1, price: 1 },
        { name: "products_approval_category_price" }
      ),
    ])
      .then(() => undefined)
      .catch((error: unknown) => {
        publicIndexSetup = undefined;
        throw error;
      });
  }

  await publicIndexSetup;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function approvedProductFilter(): Filter<Document> {
  return {
    $and: [
      {
        $or: [
          { approvalStatus: "approved" },
          { listingStatus: "approved" },
          { status: "approved" },
        ],
      },
      { orderReservationId: { $exists: false } },
      {
        $or: [
          { quantity: { $exists: false } },
          { quantity: { $gt: 0 } },
        ],
      },
    ],
  };
}

const FEATURED_FILTER: Filter<Document> = {
  $or: [{ featured: true }, { isFeatured: true }],
};

export function shouldBackfillFeatured(query: PublicProductQuery): boolean {
  return (
    query.featured === true &&
    query.backfillFeatured === true &&
    query.page === 1 &&
    !query.search &&
    !query.category &&
    !query.condition &&
    !query.location &&
    query.minPrice === undefined &&
    query.maxPrice === undefined
  );
}

export async function searchPublicProducts(
  query: PublicProductQuery
): Promise<PublicProductPage> {
  await ensurePublicIndexes();
  const filters: Filter<Document>[] = [approvedProductFilter()];

  if (query.featured) {
    filters.push(FEATURED_FILTER);
  }
  if (query.search) {
    const pattern = new RegExp(escapeRegex(query.search), "i");
    filters.push({
      $or: [{ title: pattern }, { description: pattern }],
    });
  }
  if (query.category) {
    const alternatives: Filter<Document>[] = [
      { category: { $regex: `^${escapeRegex(query.category)}$`, $options: "i" } },
      { categorySlug: { $regex: `^${escapeRegex(query.category)}$`, $options: "i" } },
      { categoryId: query.category },
    ];
    if (/^[0-9a-fA-F]{24}$/.test(query.category)) {
      alternatives.push({ categoryId: new ObjectId(query.category) });
    }
    filters.push({ $or: alternatives });
  }
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    const price: { $gte?: number; $lte?: number } = {};
    if (query.minPrice !== undefined) price.$gte = query.minPrice;
    if (query.maxPrice !== undefined) price.$lte = query.maxPrice;
    filters.push({ price });
  }
  if (query.condition) {
    filters.push({
      condition: {
        $regex: `^${escapeRegex(query.condition)}$`,
        $options: "i",
      },
    });
  }
  if (query.location) {
    filters.push({
      location: { $regex: escapeRegex(query.location), $options: "i" },
    });
  }

  const filter: Filter<Document> = { $and: filters };
  const sortDirection = query.order === "asc" ? 1 : -1;
  const sort = { [query.sortBy]: sortDirection, _id: 1 } as const;
  const collection = productCollection();

  if (shouldBackfillFeatured(query)) {
    const featured = await collection
      .find(filter)
      .project(publicProductProjection)
      .sort(sort)
      .limit(query.limit)
      .toArray();

    const shortfall = query.limit - featured.length;
    if (shortfall <= 0) {
      return { data: featured, totalItems: featured.length };
    }

    const selectedIds = featured.map((product) => product._id);
    const backfill = await collection
      .find({
        $and: [approvedProductFilter(), { _id: { $nin: selectedIds } }],
      })
      .project(publicProductProjection)
      .sort(sort)
      .limit(shortfall)
      .toArray();

    const data = [...featured, ...backfill];
    return { data, totalItems: data.length };
  }

  const [totalItems, data] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .find(filter)
      .project(publicProductProjection)
      .sort(sort)
      .skip((query.page - 1) * query.limit)
      .limit(query.limit)
      .toArray(),
  ]);
  return { data, totalItems };
}

export async function getProductByIdFromDB(
  id: string,
  publicOnly = false
) {
  if (!publicOnly) {
    return productCollection().findOne({ _id: new ObjectId(id) });
  }
  await ensurePublicIndexes();
  const baseFilter = approvedProductFilter();
  return productCollection().findOne({
    _id: new ObjectId(id),
    $and: baseFilter.$and,
  }, { projection: publicProductProjection });
}

export function updateProductInDB(
  id: string,
  updateData: ProductUpdateData,
  ownerId?: string
) {
  const ownerFilter = ownerId
    ? {
        sellerId: {
          $in: /^[0-9a-fA-F]{24}$/.test(ownerId)
            ? [ownerId, new ObjectId(ownerId)]
            : [ownerId],
        },
      }
    : {};
  return productCollection().updateOne(
    { _id: new ObjectId(id), ...ownerFilter },
    { $set: updateData }
  );
}

export async function listSellerProducts(
  sellerId: string,
  status: string | undefined,
  page: number,
  limit: number
): Promise<AdminProductPage> {
  const sellerValues = /^[0-9a-fA-F]{24}$/.test(sellerId)
    ? [sellerId, new ObjectId(sellerId)]
    : [sellerId];
  const filter: Filter<Document> = {
    sellerId: { $in: sellerValues },
    ...(status ? { $and: [{ $or: [{ approvalStatus: status }, { listingStatus: status }, { status }] }] } : {}),
  };
  const collection = productCollection();
  const [totalItems, data] = await Promise.all([
    collection.countDocuments(filter),
    collection.find(filter, { projection: sellerProductProjection })
      .sort({ createdAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);
  return { data, totalItems };
}

function ownerValues(ownerId: string): (string | ObjectId)[] {
  return /^[0-9a-fA-F]{24}$/.test(ownerId) ? [ownerId, new ObjectId(ownerId)] : [ownerId];
}

export async function appendOwnedProductImages(
  id: string,
  ownerId: string,
  imageUrls: string[]
): Promise<boolean> {
  const collection = productCollection();
  const filter = { _id: new ObjectId(id), sellerId: { $in: ownerValues(ownerId) } };
  const current = await collection.findOne(filter, { projection: { image: 1, images: 1 } });
  if (!current) return false;
  const existing = Array.isArray(current.images)
    ? current.images.filter((value): value is string => typeof value === "string")
    : typeof current.image === "string" && current.image ? [current.image] : [];
  const merged = [...new Set([...existing, ...imageUrls])].slice(0, 12);
  const result = await collection.updateOne(filter, {
    $set: {
      image: merged[0],
      images: merged,
      approvalStatus: "pending",
      listingStatus: "pending",
      status: "pending",
      isApproved: false,
      updatedAt: new Date(),
    },
  });
  return result.matchedCount === 1;
}

export async function removeOwnedProductImage(
  id: string,
  ownerId: string,
  imageUrl: string
): Promise<boolean> {
  const collection = productCollection();
  const filter = { _id: new ObjectId(id), sellerId: { $in: ownerValues(ownerId) } };
  const current = await collection.findOne(filter, { projection: { image: 1, images: 1 } });
  if (!current) return false;
  const images = Array.isArray(current.images)
    ? current.images.filter((value) => value !== imageUrl)
    : [];
  const image = current.image === imageUrl ? images[0] : current.image;
  await collection.updateOne(filter, {
    $set: {
      images,
      ...(image ? { image } : {}),
      updatedAt: new Date(),
      approvalStatus: "pending",
      listingStatus: "pending",
      status: "pending",
      isApproved: false,
    },
    ...(!image ? { $unset: { image: "" } } : {}),
  });
  return true;
}

export async function listAdminProducts(
  status: ListingModerationStatus | undefined,
  page: number,
  limit: number
): Promise<AdminProductPage> {
  const filter: Filter<Document> = status
    ? moderationStatusFilter(status)
    : {};
  const collection = productCollection();
  const [totalItems, data] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .find(filter, {
        projection: {
          sellerEmail: 0,
          sellerPhone: 0,
          email: 0,
          phone: 0,
          nid: 0,
          identityDocument: 0,
          password: 0,
        },
      })
      .sort({ createdAt: -1, _id: 1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .toArray(),
  ]);
  return { data, totalItems };
}

export async function findAdminProductById(id: string): Promise<Document | null> {
  return productCollection().findOne(
    { _id: new ObjectId(id) },
    {
      projection: {
        sellerEmail: 0,
        sellerPhone: 0,
        email: 0,
        phone: 0,
        nid: 0,
        identityDocument: 0,
        password: 0,
      },
    }
  );
}

export async function reviewPendingProduct(
  id: string,
  status: Exclude<ListingModerationStatus, "pending">,
  reviewerId: string,
  rejectionReason?: string
): Promise<Document | null> {
  const now = new Date();
  const setFields: ProductUpdateData = {
    approvalStatus: status,
    listingStatus: status,
    status,
    isApproved: status === "approved",
    reviewedBy: reviewerId,
    reviewedAt: now,
    updatedAt: now,
  };
  if (status === "rejected") {
    setFields.rejectionReason = rejectionReason;
  }

  return productCollection().findOneAndUpdate(
    {
      _id: new ObjectId(id),
      ...moderationStatusFilter("pending"),
    },
    {
      $set: setFields,
      ...(status === "approved" ? { $unset: { rejectionReason: "" } } : {}),
    },
    { returnDocument: "after" }
  );
}

export async function deleteProductFromDB(id: string, ownerId?: string) {
  const sellerValues = ownerId && /^[0-9a-fA-F]{24}$/.test(ownerId)
    ? [ownerId, new ObjectId(ownerId)]
    : ownerId ? [ownerId] : undefined;
  const filter: Filter<Document> = {
    _id: new ObjectId(id),
    ...(sellerValues ? { sellerId: { $in: sellerValues } } : {}),
    orderReservationId: { $exists: false },
  };
  const product = await productCollection().findOne(filter, { projection: { _id: 1 } });
  if (!product) return { deletedCount: 0, hasOrders: false };
  const existingOrder = await getDB().collection("orders").findOne({
    listingId: new ObjectId(id),
    status: { $ne: "cancelled" },
  }, { projection: { _id: 1 } });
  if (existingOrder) return { deletedCount: 0, hasOrders: true };
  const result = await productCollection().deleteOne(filter);
  return { deletedCount: result.deletedCount, hasOrders: false };
}
