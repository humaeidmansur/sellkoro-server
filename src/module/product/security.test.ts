import assert from "node:assert/strict";
import test from "node:test";
import {
  hasOnlyListingFields,
  publicProductProjection,
  toPublicProduct,
  validateListingInput,
} from "./public-fields.js";
import { shouldBackfillFeatured } from "./model.js";

test("listing input accepts supported public listing fields", () => {
  assert.equal(
    hasOnlyListingFields({
      title: "Test listing",
      description: "Test description",
      price: 12,
      currency: "USD",
      condition: "used",
      category: "books",
      categoryId: "category-id",
      categorySlug: "books",
      location: "Town",
      quantity: 1,
      image: "https://example.invalid/listing.jpg",
      images: ["https://example.invalid/listing.jpg"],
    }),
    true,
  );
});

test("listing validation accepts a valid create and rejects server-managed fields", () => {
  const valid = validateListingInput({
    title: "Used camera",
    description: "A camera in good condition",
    price: 250,
    condition: "used",
    category: "cameras",
    location: "Auckland",
    quantity: 1,
  }, false);
  assert.equal("data" in valid, true);
  assert.equal("error" in validateListingInput({ title: "Edited", status: "approved" }, true), true);
  assert.equal("error" in validateListingInput({ price: -1 }, true), true);
});

test("listing input rejects seller-private and internal fields", () => {
  for (const field of [
    "sellerId",
    "sellerEmail",
    "sellerPhone",
    "email",
    "phone",
    "nid",
    "identityDocument",
    "identityDocumentEncrypted",
    "password",
    "reviewedBy",
    "reviewedAt",
    "rejectionReason",
    "approvalStatus",
    "status",
    "featured",
    "_id",
  ]) {
    assert.equal(hasOnlyListingFields({ title: "Test listing", [field]: "sentinel" }), false);
  }
});

test("public product projection omits unapproved document fields", () => {
  const projected = toPublicProduct({
    _id: "synthetic-id",
    title: "Test listing",
    description: "Public description",
    sellerId: "private-sentinel",
    sellerEmail: "private-sentinel",
    sellerPhone: "private-sentinel",
    identityDocumentEncrypted: "private-sentinel",
    reviewedBy: "internal-sentinel",
    rejectionReason: "internal-sentinel",
    isActive: false,
    featured: true,
  });

  assert.deepEqual(projected, {
    _id: "synthetic-id",
    title: "Test listing",
    description: "Public description",
  });
  assert.deepEqual(Object.keys(publicProductProjection).sort(), [
    "_id",
    "category",
    "categoryId",
    "categorySlug",
    "condition",
    "createdAt",
    "currency",
    "description",
    "image",
    "images",
    "location",
    "price",
    "quantity",
    "title",
  ]);
});

test("featured shortfall backfill is limited to an unfiltered first page", () => {
  const base = {
    sortBy: "createdAt",
    order: "desc",
    page: 1,
    limit: 8,
    featured: true,
    backfillFeatured: true,
  } as const;
  assert.equal(shouldBackfillFeatured(base), true);
  assert.equal(shouldBackfillFeatured({ ...base, featured: false }), false);
  assert.equal(shouldBackfillFeatured({ ...base, backfillFeatured: false }), false);
  assert.equal(shouldBackfillFeatured({ ...base, page: 2 }), false);
  assert.equal(shouldBackfillFeatured({ ...base, search: "bike" }), false);
  assert.equal(shouldBackfillFeatured({ ...base, category: "Electronics" }), false);
  assert.equal(shouldBackfillFeatured({ ...base, minPrice: 10 }), false);
});
