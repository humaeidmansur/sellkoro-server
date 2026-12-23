import { ObjectId, type OptionalId } from "mongodb";
import { getDB } from "../../config/db.js";

export interface Category {
  _id: ObjectId;
  name: string;
  nameKey: string;
  slug: string;
  description: string;
  image: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type NewCategory = Omit<Category, "_id" | "createdAt" | "updatedAt">;
export type CategoryUpdate = Partial<
  Pick<Category, "name" | "nameKey" | "slug" | "description" | "image">
>;

let indexSetup: Promise<void> | undefined;

async function ensureIndexes(): Promise<void> {
  if (!indexSetup) {
    const collection = getDB().collection<Category>("categories");
    indexSetup = Promise.all([
      collection.createIndex(
        { nameKey: 1 },
        { unique: true, name: "categories_unique_name" }
      ),
      collection.createIndex(
        { slug: 1 },
        { unique: true, name: "categories_unique_slug" }
      ),
      collection.createIndex(
        { isActive: 1, name: 1 },
        { name: "categories_active_name" }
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

export async function insertCategory(
  category: NewCategory
): Promise<Category> {
  await ensureIndexes();
  const now = new Date();
  const document = {
    ...category,
    createdAt: now,
    updatedAt: now,
  };
  const result = await getDB()
    .collection<OptionalId<Category>>("categories")
    .insertOne(document);
  return { ...document, _id: result.insertedId };
}

export async function findCategoryById(
  id: ObjectId,
  activeOnly: boolean
): Promise<Category | null> {
  await ensureIndexes();
  return getDB()
    .collection<Category>("categories")
    .findOne({ _id: id, ...(activeOnly ? { isActive: true } : {}) });
}

export async function findCategories(
  activeOnly: boolean
): Promise<Category[]> {
  await ensureIndexes();
  return getDB()
    .collection<Category>("categories")
    .find(activeOnly ? { isActive: true } : {})
    .sort({ name: 1 })
    .toArray();
}

export async function updateCategoryById(
  id: ObjectId,
  update: CategoryUpdate
): Promise<Category | null> {
  await ensureIndexes();
  const result = await getDB()
    .collection<Category>("categories")
    .findOneAndUpdate(
      { _id: id },
      { $set: { ...update, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
  return result;
}

export async function setCategoryActive(
  id: ObjectId,
  isActive: boolean
): Promise<Category | null> {
  await ensureIndexes();
  return getDB()
    .collection<Category>("categories")
    .findOneAndUpdate(
      { _id: id },
      { $set: { isActive, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
}

export async function categoryHasListings(
  category: Category
): Promise<boolean> {
  const categoryId = category._id;
  const categoryIdString = categoryId.toHexString();
  const match = await getDB()
    .collection("products")
    .findOne(
      {
        $or: [
          { categoryId },
          { categoryId: categoryIdString },
          { category: category.slug },
          { category: { $regex: `^${escapeRegex(category.name)}$`, $options: "i" } },
          { category: categoryIdString },
          { categorySlug: category.slug },
        ],
      },
      { projection: { _id: 1 } }
    );
  return match !== null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function deleteCategoryById(id: ObjectId): Promise<boolean> {
  await ensureIndexes();
  const result = await getDB()
    .collection<Category>("categories")
    .deleteOne({ _id: id });
  return result.deletedCount === 1;
}
