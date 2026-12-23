import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
} from "node:crypto";
import type { IdentityDocumentType } from "./model.js";

const CIPHER = "aes-256-gcm";
const VERSION = "v1";

function getEncryptionKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new Error("Identity document encryption is not configured");
  }

  return createHmac("sha256", secret)
    .update("SellKoro:sellerApplication:identityDocument:v1")
    .digest();
}

export function encryptIdentityDocument(
  type: IdentityDocumentType,
  number: string
): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(CIPHER, getEncryptionKey(), iv);
  const encrypted = Buffer.concat([
    cipher.update(number, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return [
    VERSION,
    type,
    iv.toString("base64url"),
    tag.toString("base64url"),
    encrypted.toString("base64url"),
  ].join(".");
}

export function decryptIdentityDocument(
  value: string
): { type: IdentityDocumentType; number: string } {
  const [version, type, ivValue, tagValue, encryptedValue, extra] =
    value.split(".");
  if (
    version !== VERSION ||
    (type !== "nid" && type !== "passport" && type !== "other") ||
    !ivValue ||
    !tagValue ||
    encryptedValue === undefined ||
    extra !== undefined
  ) {
    throw new Error("Stored identity document is invalid");
  }

  const decipher = createDecipheriv(
    CIPHER,
    getEncryptionKey(),
    Buffer.from(ivValue, "base64url")
  );
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  const number = Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");

  return { type, number };
}
