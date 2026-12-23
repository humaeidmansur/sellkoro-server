import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import {
  categoryHasListings,
  deleteCategoryById,
  findCategories,
  findCategoryById,
  insertCategory,
  setCategoryActive,
  updateCategoryById,
  type Category,
  type CategoryUpdate,
} from "./model.js";

function isObjectId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);
}

function parseId(value: unknown): ObjectId | undefined {
  return isObjectId(value) ? new ObjectId(value) : undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function slugify(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function validSlug(value: string): boolean {
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 120;
}

function publicCategory(category: Category) {
  const { nameKey: _nameKey, ...data } = category;
  return data;
}

function isDuplicateKey(error: unknown): boolean {
  return (
    isRecord(error) &&
    "code" in error &&
    error.code === 11000
  );
}

function sendDuplicate(res: Response): void {
  res.status(409).json({
    success: false,
    message: "Category name or slug already exists",
  });
}

export async function listPublicCategories(
  _req: Request,
  res: Response
): Promise<void> {
  try {
    const categories = await findCategories(true);
    res.status(200).json({
      success: true,
      data: categories.map(publicCategory),
    });
  } catch {
    console.error("Public category lookup failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve categories",
    });
  }
}

export async function getPublicCategory(
  req: Request,
  res: Response
): Promise<void> {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid category ID" });
    return;
  }

  try {
    const category = await findCategoryById(id, true);
    if (!category) {
      res.status(404).json({ success: false, message: "Category not found" });
      return;
    }
    res.status(200).json({ success: true, data: publicCategory(category) });
  } catch {
    console.error("Public category lookup failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve category",
    });
  }
}

export async function listAdminCategories(
  _req: Request,
  res: Response
): Promise<void> {
  try {
    const categories = await findCategories(false);
    res.status(200).json({
      success: true,
      data: categories.map(publicCategory),
    });
  } catch {
    console.error("Admin category lookup failed");
    res.status(500).json({
      success: false,
      message: "Could not retrieve categories",
    });
  }
}

export async function createCategory(
  req: Request,
  res: Response
): Promise<void> {
  if (!isRecord(req.body)) {
    res.status(400).json({ success: false, message: "Category data is required" });
    return;
  }

  const allowedFields = new Set([
    "name",
    "slug",
    "description",
    "image",
    "isActive",
  ]);
  if (Object.keys(req.body).some((key) => !allowedFields.has(key))) {
    res.status(400).json({
      success: false,
      message: "Category contains unsupported fields",
    });
    return;
  }

  const name =
    typeof req.body.name === "string" ? req.body.name.trim() : "";
  const slugInput =
    typeof req.body.slug === "string" ? req.body.slug.trim().toLowerCase() : "";
  const slug = slugInput || slugify(name);
  const description =
    typeof req.body.description === "string"
      ? req.body.description.trim()
      : "";
  const image = typeof req.body.image === "string" ? req.body.image.trim() : "";
  const isActive = req.body.isActive ?? true;

  if (name.length < 2 || name.length > 100) {
    res.status(400).json({
      success: false,
      message: "Category name must be between 2 and 100 characters",
    });
    return;
  }
  if (!validSlug(slug)) {
    res.status(400).json({ success: false, message: "Invalid category slug" });
    return;
  }
  if (description.length > 1000 || image.length > 2048) {
    res.status(400).json({
      success: false,
      message: "Category description or image URL is too long",
    });
    return;
  }
  if (
    image &&
    (() => {
      try {
        const url = new URL(image);
        return url.protocol !== "http:" && url.protocol !== "https:";
      } catch {
        return true;
      }
    })()
  ) {
    res.status(400).json({
      success: false,
      message: "Category image must be an HTTP(S) URL",
    });
    return;
  }
  if (typeof isActive !== "boolean") {
    res.status(400).json({ success: false, message: "isActive must be boolean" });
    return;
  }

  try {
    const category = await insertCategory({
      name,
      nameKey: name.toLocaleLowerCase("en-US"),
      slug,
      description,
      image,
      isActive,
    });
    res.status(201).json({
      success: true,
      message: "Category created",
      data: publicCategory(category),
    });
  } catch (error: unknown) {
    if (isDuplicateKey(error)) {
      sendDuplicate(res);
      return;
    }
    console.error("Category creation failed");
    res.status(500).json({
      success: false,
      message: "Could not create category",
    });
  }
}

export async function updateCategory(
  req: Request,
  res: Response
): Promise<void> {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid category ID" });
    return;
  }
  if (!isRecord(req.body) || Object.keys(req.body).length === 0) {
    res.status(400).json({ success: false, message: "Update data is required" });
    return;
  }

  const allowedFields = new Set(["name", "slug", "description", "image"]);
  if (Object.keys(req.body).some((key) => !allowedFields.has(key))) {
    res.status(400).json({
      success: false,
      message: "Category update contains unsupported fields",
    });
    return;
  }

  const update: CategoryUpdate = {};
  if (req.body.name !== undefined) {
    if (
      typeof req.body.name !== "string" ||
      req.body.name.trim().length < 2 ||
      req.body.name.trim().length > 100
    ) {
      res.status(400).json({ success: false, message: "Invalid category name" });
      return;
    }
    update.name = req.body.name.trim();
    update.nameKey = update.name.toLocaleLowerCase("en-US");
    if (req.body.slug === undefined) update.slug = slugify(update.name);
  }
  if (req.body.slug !== undefined) {
    if (typeof req.body.slug !== "string") {
      res.status(400).json({ success: false, message: "Invalid category slug" });
      return;
    }
    update.slug = req.body.slug.trim().toLowerCase();
  }
  if (req.body.description !== undefined) {
    if (
      typeof req.body.description !== "string" ||
      req.body.description.trim().length > 1000
    ) {
      res.status(400).json({
        success: false,
        message: "Invalid category description",
      });
      return;
    }
    update.description = req.body.description.trim();
  }
  if (req.body.image !== undefined) {
    if (typeof req.body.image !== "string" || req.body.image.trim().length > 2048) {
      res.status(400).json({ success: false, message: "Invalid image URL" });
      return;
    }
    update.image = req.body.image.trim();
  }
  if (update.slug && !validSlug(update.slug)) {
    res.status(400).json({ success: false, message: "Invalid category slug" });
    return;
  }
  if (
    update.image &&
    (() => {
      try {
        const url = new URL(update.image);
        return url.protocol !== "http:" && url.protocol !== "https:";
      } catch {
        return true;
      }
    })()
  ) {
    res.status(400).json({
      success: false,
      message: "Category image must be an HTTP(S) URL",
    });
    return;
  }

  try {
    const category = await updateCategoryById(id, update);
    if (!category) {
      res.status(404).json({ success: false, message: "Category not found" });
      return;
    }
    res.status(200).json({
      success: true,
      message: "Category updated",
      data: publicCategory(category),
    });
  } catch (error: unknown) {
    if (isDuplicateKey(error)) {
      sendDuplicate(res);
      return;
    }
    console.error("Category update failed");
    res.status(500).json({
      success: false,
      message: "Could not update category",
    });
  }
}

export async function updateCategoryStatus(
  req: Request,
  res: Response
): Promise<void> {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid category ID" });
    return;
  }
  if (
    !isRecord(req.body) ||
    Object.keys(req.body).some((key) => key !== "isActive") ||
    typeof req.body.isActive !== "boolean"
  ) {
    res.status(400).json({
      success: false,
      message: "isActive must be a boolean",
    });
    return;
  }

  try {
    const category = await setCategoryActive(id, req.body.isActive);
    if (!category) {
      res.status(404).json({ success: false, message: "Category not found" });
      return;
    }
    res.status(200).json({
      success: true,
      message: "Category status updated",
      data: publicCategory(category),
    });
  } catch {
    console.error("Category status update failed");
    res.status(500).json({
      success: false,
      message: "Could not update category status",
    });
  }
}

export async function deleteCategory(
  req: Request,
  res: Response
): Promise<void> {
  const id = parseId(req.params.id);
  if (!id) {
    res.status(400).json({ success: false, message: "Invalid category ID" });
    return;
  }

  try {
    const category = await findCategoryById(id, false);
    if (!category) {
      res.status(404).json({ success: false, message: "Category not found" });
      return;
    }
    if (await categoryHasListings(category)) {
      res.status(409).json({
        success: false,
        message: "Category is referenced by listings and cannot be deleted",
      });
      return;
    }
    const deleted = await deleteCategoryById(id);
    if (!deleted) {
      res.status(409).json({
        success: false,
        message: "Category changed before deletion; retry the request",
      });
      return;
    }
    res.status(200).json({
      success: true,
      message: "Category deleted",
      data: { id: id.toHexString() },
    });
  } catch {
    console.error("Category deletion failed");
    res.status(500).json({
      success: false,
      message: "Could not delete category",
    });
  }
}
