import assert from "node:assert/strict";
import test from "node:test";
import {
  ensureAdminRole,
  hasAdminRole,
  normalizeAdminEmail,
  validateAdminProvisioningInput,
} from "./admin-provisioning.js";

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
