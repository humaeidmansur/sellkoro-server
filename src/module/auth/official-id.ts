import type { Request, Response } from "express";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { ObjectId } from "mongodb";
import { getDB } from "../../config/db.js";

const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 15 * 60_000;
const KEY_LENGTH = 32;

const attempts = new Map<string, { count: number; resetAt: number }>();

/** Server-side helper for provisioning an administrator's Official ID hash. */
export function hashOfficialId(value: string): string {
  const salt = randomBytes(16).toString("hex");
  const key = scryptSync(normalizeOfficialId(value), salt, KEY_LENGTH).toString("hex");
  return `scrypt$${salt}$${key}`;
}

function normalizeOfficialId(value: string): string {
  return value.trim().toUpperCase().replace(/[\s-]+/g, "");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasAdminRole(role: unknown): boolean {
  return typeof role === "string" && role.split(",").some((item) => item.trim() === "admin");
}

function consumeAttempt(userId: string): boolean {
  const now = Date.now();
  const current = attempts.get(userId);
  if (!current || current.resetAt <= now) {
    attempts.set(userId, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
    return true;
  }
  if (current.count >= MAX_ATTEMPTS) return false;
  current.count += 1;
  return true;
}

export function verifyOfficialIdHash(candidate: string, stored: string): boolean {
  return verifyHash(normalizeOfficialId(candidate), stored);
}

function verifyHash(candidate: string, stored: string): boolean {
  const [scheme, salt, expectedHex] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !expectedHex) return false;
  let expected: Buffer;
  try {
    expected = Buffer.from(expectedHex, "hex");
  } catch {
    return false;
  }
  if (expected.length !== KEY_LENGTH) return false;
  const actual = scryptSync(candidate, salt, KEY_LENGTH);
  return timingSafeEqual(actual, expected);
}

export async function verifyOfficialId(
  req: Request,
  res: Response
): Promise<void> {
  const userId = typeof req.user?.sub === "string" ? req.user.sub : "";
  if (!/^[0-9a-fA-F]{24}$/.test(userId)) {
    res.status(401).json({ success: false, message: "A valid authenticated session is required" });
    return;
  }
  if (!isRecord(req.body) || typeof req.body.officialId !== "string") {
    res.status(400).json({ success: false, message: "Official ID is required" });
    return;
  }
  const officialId = req.body.officialId.trim();
  if (officialId.length < 4 || officialId.length > 64 || !/^[A-Za-z0-9\s-]+$/.test(officialId)) {
    res.status(400).json({ success: false, message: "Official ID format is invalid" });
    return;
  }
  if (!consumeAttempt(userId)) {
    res.status(429).json({ success: false, message: "Too many Official ID attempts. Try again later." });
    return;
  }

  try {
    const user = await getDB().collection("user").findOne(
      { _id: new ObjectId(userId) },
      { projection: { role: 1, banned: 1, officialIdHash: 1 } }
    );
    if (!user || user.banned === true || !hasAdminRole(user.role)) {
      res.status(403).json({ success: false, message: "Administrator access is required. No role was changed." });
      return;
    }
    if (typeof user.officialIdHash !== "string" || !user.officialIdHash) {
      res.status(403).json({
        success: false,
        message: "Official ID verification is not configured for any administrator account.",
      });
      return;
    }
    if (!verifyHash(normalizeOfficialId(officialId), user.officialIdHash)) {
      res.status(403).json({ success: false, message: "Official ID was not accepted. Administrator access was not granted." });
      return;
    }
    res.status(200).json({ success: true, data: { verified: true } });
  } catch {
    res.status(502).json({ success: false, message: "Official ID could not be verified right now." });
  }
}
