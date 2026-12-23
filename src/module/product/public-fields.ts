const listingFields = [
  "title",
  "description",
  "price",
  "currency",
  "condition",
  "category",
  "categoryId",
  "categorySlug",
  "location",
  "quantity",
  "image",
  "images",
] as const;

const publicProductFields = [
  ...listingFields,
  "createdAt",
] as const;

const sellerManagementFields = [
  ...publicProductFields,
  "approvalStatus",
  "listingStatus",
  "status",
  "rejectionReason",
  "reviewedAt",
  "isActive",
] as const;

const listingFieldSet = new Set<string>(listingFields);
const allowedConditions = new Set(["new", "like new", "good", "used", "fair", "poor"]);

export type ListingInputResult =
  | { data: Record<string, unknown> }
  | { error: string };

export const publicProductProjection = Object.freeze(
  Object.fromEntries(
    ["_id", ...publicProductFields].map((field) => [field, 1] as const),
  ),
);

export function hasOnlyListingFields(
  value: Record<string, unknown>,
): boolean {
  return Object.keys(value).every((field) => listingFieldSet.has(field));
}

export function toPublicProduct(
  product: Record<string, unknown>,
): Record<string, unknown> {
  return Object.fromEntries(
    ["_id", ...publicProductFields]
      .filter((field) => Object.hasOwn(product, field))
      .map((field) => [field, product[field]]),
  );
}

export const sellerProductProjection = Object.freeze(
  Object.fromEntries(
    ["_id", ...sellerManagementFields].map((field) => [field, 1] as const),
  ),
);

export function validateListingInput(
  value: unknown,
  partial: boolean,
): ListingInputResult {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return { error: "Listing data must be an object" };
  }
  const body = value as Record<string, unknown>;
  if (!Object.keys(body).length) return { error: "At least one listing field is required" };
  if (!hasOnlyListingFields(body)) return { error: "Listing contains unsupported fields" };

  const required = ["title", "description", "price", "condition", "category", "location", "quantity"];
  if (!partial && required.some((field) => !Object.hasOwn(body, field))) {
    return { error: "Title, description, price, condition, category, location, and quantity are required" };
  }

  const normalized: Record<string, unknown> = {};
  for (const [field, input] of Object.entries(body)) {
    if (field === "title" || field === "description" || field === "condition" ||
        field === "category" || field === "categorySlug" || field === "location" ||
        field === "currency" || field === "categoryId") {
      if (typeof input !== "string") return { error: `${field} must be a string` };
      const clean = input.trim();
      const max = field === "description" ? 5000 : field === "title" ? 180 : field === "currency" ? 3 : 160;
      if (!clean || clean.length > max) return { error: `${field} has an invalid length` };
      if (field === "currency" && !/^[A-Za-z]{3}$/.test(clean)) return { error: "currency must be a three-letter code" };
      if (field === "condition" && !allowedConditions.has(clean.toLowerCase())) return { error: "condition is not supported" };
      normalized[field] = field === "currency" ? clean.toLowerCase() : clean;
      continue;
    }
    if (field === "price") {
      if (typeof input !== "number" || !Number.isFinite(input) || input <= 0 || input > 1_000_000_000_000) {
        return { error: "price must be a positive number within the allowed range" };
      }
      normalized.price = Math.round(input * 100) / 100;
      continue;
    }
    if (field === "quantity") {
      if (typeof input !== "number" || !Number.isSafeInteger(input) || input < 0 || input > 1_000_000) {
        return { error: "quantity must be a whole number between 0 and 1,000,000" };
      }
      normalized.quantity = input;
      continue;
    }
    if (field === "image") {
      if (typeof input !== "string" || input.length > 2048) return { error: "image must be an HTTP(S) URL" };
      if (input) {
        try {
          const url = new URL(input);
          if (url.protocol !== "https:" && url.protocol !== "http:") return { error: "image must be an HTTP(S) URL" };
        } catch {
          return { error: "image must be an HTTP(S) URL" };
        }
      }
      normalized.image = input.trim();
      continue;
    }
    if (field === "images") {
      if (!Array.isArray(input) || input.length > 12 || input.some((item) => typeof item !== "string" || item.length > 2048)) {
        return { error: "images must contain at most 12 HTTP(S) URLs" };
      }
      for (const item of input) {
        try {
          const url = new URL(item as string);
          if (url.protocol !== "https:" && url.protocol !== "http:") return { error: "images must contain only HTTP(S) URLs" };
        } catch {
          return { error: "images must contain only HTTP(S) URLs" };
        }
      }
      normalized.images = input.map((item) => (item as string).trim());
    }
  }
  return { data: normalized };
}
