import assert from "node:assert/strict";
import test from "node:test";
import { ObjectId } from "mongodb";
import { verifyPassword } from "better-auth/crypto";
import {
  ensureAdminRole,
  hasAdminRole,
  normalizeAdminEmail,
  reconcileAdministrator,
  validateAdminProvisioningInput,
} from "./admin-provisioning.js";
import { verifyOfficialIdHash } from "../module/auth/official-id.js";

class FakeCollection {
  docs: Record<string, unknown>[] = [];

  constructor(docs: Record<string, unknown>[] = []) {
    this.docs = docs;
  }

  async findOne(query: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    return this.docs.find((doc) => {
      for (const [key, value] of Object.entries(query)) {
        if (key === "email" && value && typeof value === "object" && "$regex" in (value as Record<string, unknown>)) {
          const pattern = new RegExp((value as { $regex: string }).$regex, (value as { $options?: string }).$options ?? "i");
          if (!pattern.test(String(doc.email ?? ""))) return false;
        } else if (doc[key] !== value) return false;
      }
      return true;
    }) ?? null;
  }

  async insertOne(doc: Record<string, unknown>) {
    this.docs.push(doc);
    return { insertedId: doc._id };
  }

  async updateOne(filter: Record<string, unknown>, update: Record<string, unknown>) {
    const doc = this.docs.find((item) => Object.entries(filter).every(([key, value]) => item[key] === value));
    if (!doc) return { matchedCount: 0 };
    if (update.$set) Object.assign(doc, update.$set);
    return { matchedCount: 1 };
  }
}

class FakeDb {
  collections: Record<string, FakeCollection> = {};

  collection(name: "user" | "account") {
    if (!this.collections[name]) this.collections[name] = new FakeCollection();
    return this.collections[name];
  }
}

const input = validateAdminProvisioningInput({
  email: "  Admin@Example.COM ",
  password: "long-enough-password",
  officialId: "ADM-1234",
});
assert.equal(input.ok, true);
if (!input.ok) throw new Error("invalid test input");

test("admin provisioning rejects missing or malformed runtime inputs", () => {
  assert.equal(validateAdminProvisioningInput({}).ok, false);
  assert.equal(validateAdminProvisioningInput({
    email: "admin@example.com",
    password: "short",
    officialId: "ADM-1234",
  }).ok, false);
  assert.equal(validateAdminProvisioningInput({
    email: "admin@example.com",
    password: "long-enough-password",
    officialId: "<script>",
  }).ok, false);
});

test("admin provisioning normalizes email and uses Better Auth role model", () => {
  assert.equal(normalizeAdminEmail("  ADMIN@Example.COM "), "admin@example.com");
  const valid = validateAdminProvisioningInput({
    email: "  ADMIN@Example.COM ",
    password: "long-enough-password",
    officialId: "ADM-1234",
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.value.email, "admin@example.com");
    assert.equal(valid.value.officialId, "ADM-1234");
  }
  assert.equal(hasAdminRole("user,admin"), true);
  assert.equal(hasAdminRole("user,seller"), false);
  assert.equal(ensureAdminRole("user,seller"), "admin");
  assert.equal(ensureAdminRole("user,admin"), "user,admin");
});

test("admin provisioning creates the account idempotently", async () => {
  const db = new FakeDb();
  const first = await reconcileAdministrator(db, input.value);
  assert.equal(first.created, true);
  assert.equal(first.roleUpdated, true);
  assert.equal(first.officialIdUpdated, true);
  assert.equal(first.passwordUpdated, true);

  const user = db.collections.user.docs[0] as Record<string, unknown>;
  assert.equal(user.email, "admin@example.com");
  assert.equal(user.role, "admin");
  assert.equal(typeof user.officialIdHash, "string");
  assert.equal(verifyOfficialIdHash("ADM-1234", String(user.officialIdHash)), true);

  const account = db.collections.account.docs[0] as Record<string, unknown>;
  assert.equal(account.providerId, "credential");
  const verified = await verifyPassword({ hash: String(account.password), password: "long-enough-password" });
  assert.equal(verified, true);

  const second = await reconcileAdministrator(db, input.value);
  assert.deepEqual(second, { created: false, roleUpdated: false, officialIdUpdated: false, passwordUpdated: false });
  assert.equal(db.collections.user.docs.length, 1);
  assert.equal(db.collections.account.docs.length, 1);
});

test("admin provisioning reconciles an existing non-admin account", async () => {
  const userId = new ObjectId();
  const users = new FakeCollection([
    { _id: userId, email: "Admin@Example.COM", role: "user", officialIdHash: "old" },
  ]);
  const db = new FakeDb();
  db.collections.user = users;
  const result = await reconcileAdministrator(db, input.value);
  assert.equal(result.created, false);
  assert.equal(result.roleUpdated, true);
  assert.equal(result.officialIdUpdated, true);
  assert.equal(result.passwordUpdated, true);
  const updated = users.docs[0] as Record<string, unknown>;
  assert.equal(updated.role, "admin");
  assert.equal(verifyOfficialIdHash("ADM-1234", String(updated.officialIdHash)), true);
});
