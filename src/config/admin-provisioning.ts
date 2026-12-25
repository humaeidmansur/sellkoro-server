import { ObjectId } from "mongodb";
import { hashPassword, verifyPassword } from "better-auth/crypto";
import { hashOfficialId, verifyOfficialIdHash } from "../module/auth/official-id.js";

export interface AdminProvisioningInput {
  email: string;
  password: string;
  officialId: string;
  name?: string;
}

export interface AdminProvisioningResult {
  created: boolean;
  roleUpdated: boolean;
  officialIdUpdated: boolean;
  passwordUpdated: boolean;
}

export interface AdministratorCollectionOperations {
  findOne(query: unknown, options?: unknown): Promise<Record<string, unknown> | null>;
  insertOne(doc: unknown): Promise<unknown>;
  updateOne(filter: unknown, update: unknown): Promise<unknown>;
}

export interface AdministratorDatabase {
  collection(name: "user" | "account"): AdministratorCollectionOperations;
}

export const ADMIN_ROLE = "admin" as const;

export function normalizeAdminEmail(email: string): string | undefined {
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return undefined;
  }
  return normalized;
}

export function validateAdminProvisioningInput(
  input: Partial<AdminProvisioningInput>
): { ok: true; value: Required<AdminProvisioningInput> } | { ok: false; error: string } {
  const email = typeof input.email === "string" ? normalizeAdminEmail(input.email) : undefined;
  if (!email) return { ok: false, error: "ADMIN_EMAIL must be a valid email address" };

  const password = typeof input.password === "string" ? input.password : "";
  if (password.length < 10 || password.length > 256) {
    return { ok: false, error: "ADMIN_PASSWORD must be between 10 and 256 characters" };
  }

  const officialId = typeof input.officialId === "string" ? input.officialId.trim() : "";
  if (officialId.length < 4 || officialId.length > 64 || !/^[A-Za-z0-9\s-]+$/.test(officialId)) {
    return { ok: false, error: "ADMIN_OFFICIAL_ID format is invalid" };
  }

  const name = typeof input.name === "string" && input.name.trim() ? input.name.trim().slice(0, 120) : "SellKoro Administrator";
  return { ok: true, value: { email, password, officialId, name } };
}

/** Better Auth stores roles as a comma-separated string on the user document. */
export function hasAdminRole(role: unknown): boolean {
  return typeof role === "string" && role.split(",").some((part) => part.trim() === ADMIN_ROLE);
}

export function ensureAdminRole(role: unknown): string {
  return hasAdminRole(role) ? (role as string) : ADMIN_ROLE;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Idempotent reconciliation of one administrator account using Better Auth's
 * user/account role and credential hashing model. Never creates a duplicate
 * account or writes a plaintext password or Official ID.
 */
export async function reconcileAdministrator(
  db: AdministratorDatabase,
  input: Required<AdminProvisioningInput>
): Promise<AdminProvisioningResult> {
  const users = db.collection("user");
  const accounts = db.collection("account");
  const existing = await users.findOne(
    { email: { $regex: `^${escapeRegex(input.email)}$`, $options: "i" } },
    { projection: { _id: 1, email: 1, role: 1, officialIdHash: 1 } }
  );

  const officialIdHash =
    existing && typeof existing.officialIdHash === "string" && verifyOfficialIdHash(input.officialId, existing.officialIdHash)
      ? existing.officialIdHash
      : hashOfficialId(input.officialId);
  const now = new Date();

  const result: AdminProvisioningResult = {
    created: false,
    roleUpdated: false,
    officialIdUpdated: false,
    passwordUpdated: false,
  };

  let userId: ObjectId;
  if (existing) {
    userId = existing._id as ObjectId;
    const updates: Record<string, unknown> = { updatedAt: now };
    if (!hasAdminRole(existing.role)) {
      updates.role = ensureAdminRole(existing.role);
      result.roleUpdated = true;
    }
    if (existing.officialIdHash !== officialIdHash) {
      updates.officialIdHash = officialIdHash;
      result.officialIdUpdated = true;
    }
    if (Object.keys(updates).length > 1) {
      await users.updateOne({ _id: userId }, { $set: updates });
    }
  } else {
    userId = new ObjectId();
    await users.insertOne({
      _id: userId,
      email: input.email,
      emailVerified: true,
      name: input.name,
      role: ADMIN_ROLE,
      sellerStatus: "not_applied",
      officialIdHash,
      createdAt: now,
      updatedAt: now,
    });
    result.created = true;
    result.roleUpdated = true;
    result.officialIdUpdated = true;
  }

  const credential = await accounts.findOne(
    { userId, providerId: "credential" },
    { projection: { _id: 1, password: 1 } }
  );
  const currentHash = typeof credential?.password === "string" ? credential.password : undefined;
  const matches = currentHash
    ? await verifyPassword({ hash: currentHash, password: input.password }).catch(() => false)
    : false;

  if (!matches) {
    const passwordHash = await hashPassword(input.password);
    if (credential) {
      await accounts.updateOne({ _id: credential._id }, { $set: { password: passwordHash, updatedAt: now } });
    } else {
      await accounts.insertOne({
        accountId: userId.toHexString(),
        providerId: "credential",
        userId,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      });
    }
    result.passwordUpdated = true;
  }

  return result;
}
