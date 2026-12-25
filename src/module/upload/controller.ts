import type { Request, Response } from "express";
import { ObjectId } from "mongodb";
import {
  appendOwnedProductImages,
  getProductByIdFromDB,
  removeOwnedProductImage,
} from "../product/model.js";
import { getDB } from "../../config/db.js";
import { deleteStoredImage, uploadImage } from "./image-storage.js";

function validId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value);
}

export function ownerMatches(value: unknown, ownerId: string): boolean {
  return value === ownerId || (value instanceof ObjectId && value.toHexString() === ownerId);
}

async function currentProfileImage(ownerId: string): Promise<string | undefined> {
  try {
    const user = await getDB().collection("user").findOne(
      { _id: new ObjectId(ownerId) },
      { projection: { image: 1 } }
    );
    return typeof user?.image === "string" ? user.image : undefined;
  } catch {
    console.error("Could not read current profile picture");
    return undefined;
  }
}

export async function uploadProfileImage(req: Request, res: Response): Promise<void> {
  const ownerId = req.user?.sub;
  const file = req.file;
  if (!validId(ownerId) || !file) {
    res.status(401).json({ success: false, message: "A valid authenticated user and image are required" });
    return;
  }
  try {
    const previous = await currentProfileImage(ownerId);
    const stored = await uploadImage(file.buffer, "profiles", ownerId);
    if (previous && previous !== stored.url) {
      await deleteStoredImage(previous, "profiles", ownerId);
    }
    res.status(201).json({ success: true, data: { image: stored.url } });
  } catch (error: unknown) {
    const unavailable = error instanceof Error && error.message === "Image storage is not configured";
    if (unavailable) {
      res.status(503).json({ success: false, message: "Image storage is not configured" });
      return;
    }
    console.error("Profile image upload failed");
    res.status(502).json({ success: false, message: "Could not store profile image" });
  }
}

export async function removeProfileImage(req: Request, res: Response): Promise<void> {
  const ownerId = req.user?.sub;
  if (!validId(ownerId)) {
    res.status(401).json({ success: false, message: "A valid authenticated user is required" });
    return;
  }
  const previous = await currentProfileImage(ownerId);
  if (previous) {
    await deleteStoredImage(previous, "profiles", ownerId);
  }
  res.status(200).json({ success: true, message: "Stored profile image removed" });
}

export async function uploadProductImages(req: Request, res: Response): Promise<void> {
  const id = req.params.id;
  const ownerId = req.user?.sub;
  const files = Array.isArray(req.files) ? req.files : [];
  if (!validId(id)) {
    res.status(400).json({ success: false, message: "Invalid listing ID" });
    return;
  }
  if (!validId(ownerId) || !files.length) {
    res.status(400).json({ success: false, message: "A valid seller session and image files are required" });
    return;
  }
  try {
    const product = await getProductByIdFromDB(id);
    if (!product || !ownerMatches(product.sellerId, ownerId)) {
      res.status(404).json({ success: false, message: "Listing not found" });
      return;
    }
    const stored = await Promise.all(files.map((file) => uploadImage(file.buffer, "products", ownerId)));
    const imageUrls = stored.map((image) => image.url);
    if (!(await appendOwnedProductImages(id, ownerId, imageUrls))) {
      await Promise.all(imageUrls.map((url) => deleteStoredImage(url, "products", ownerId)));
      res.status(404).json({ success: false, message: "Listing not found" });
      return;
    }
    res.status(201).json({ success: true, data: { images: imageUrls } });
  } catch (error: unknown) {
    if (error instanceof Error && error.message === "Image storage is not configured") {
      res.status(503).json({ success: false, message: "Image storage is not configured" });
      return;
    }
    console.error("Product image upload failed");
    res.status(502).json({ success: false, message: "Could not store product images" });
  }
}

export async function removeProductImage(req: Request, res: Response): Promise<void> {
  const id = req.params.id;
  const ownerId = req.user?.sub;
  if (!validId(id) || !validId(ownerId)) {
    res.status(400).json({ success: false, message: "Invalid listing or seller ID" });
    return;
  }
  if (
    req.body === null ||
    typeof req.body !== "object" ||
    Array.isArray(req.body) ||
    Object.keys(req.body).length !== 1 ||
    typeof req.body.imageUrl !== "string" ||
    req.body.imageUrl.length > 2048
  ) {
    res.status(400).json({ success: false, message: "imageUrl is required" });
    return;
  }
  try {
    if (!(await removeOwnedProductImage(id, ownerId, req.body.imageUrl))) {
      res.status(404).json({ success: false, message: "Listing not found" });
      return;
    }
    await deleteStoredImage(req.body.imageUrl, "products", ownerId);
    res.status(200).json({ success: true, message: "Listing image removed" });
  } catch {
    console.error("Product image removal failed");
    res.status(500).json({ success: false, message: "Could not remove listing image" });
  }
}
