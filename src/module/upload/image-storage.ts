import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";

function configureCloudinary() {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim();
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim();
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim();
  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error("Image storage is not configured");
  }
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  return cloudName;
}

export async function uploadImage(
  buffer: Buffer,
  folder: "profiles" | "products",
  ownerId: string
): Promise<{ url: string; publicId: string }> {
  configureCloudinary();
  const publicId = `sellkoro/${folder}/${ownerId}/${randomUUID()}`;
  const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { public_id: publicId, resource_type: "image", overwrite: false, allowed_formats: ["jpg", "jpeg", "png", "webp"] },
      (error, uploaded) => {
        if (error || !uploaded) return reject(new Error("Image provider upload failed"));
        resolve(uploaded);
      }
    );
    Readable.from(buffer).pipe(stream);
  });
  return { url: result.secure_url, publicId: result.public_id };
}

export async function deleteStoredImage(
  url: string,
  folder: "profiles" | "products",
  ownerId: string
): Promise<void> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com") return;
  let cloudName: string;
  try {
    cloudName = configureCloudinary();
  } catch {
    return;
  }
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts[0] !== cloudName || parts[1] !== "image" || parts[2] !== "upload") return;
  const idParts = parts.slice(3).filter((part) => !/^v\d+$/.test(part));
  const filename = idParts.pop();
  if (!filename) return;
  idParts.push(filename.replace(/\.[^.]+$/, ""));
  const publicId = idParts.join("/");
  if (publicId !== `sellkoro/${folder}/${ownerId}/${publicId.split("/").at(-1)}`) return;
  if (!/^sellkoro\/(profiles|products)\/[a-f0-9-]{24,36}\/[a-f0-9-]{36}$/.test(publicId)) return;
  try {
    await cloudinary.uploader.destroy(publicId, { resource_type: "image", invalidate: true });
  } catch {
    console.error("Stored image cleanup failed");
  }
}
