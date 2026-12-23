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

const listingFieldSet = new Set<string>(listingFields);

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
