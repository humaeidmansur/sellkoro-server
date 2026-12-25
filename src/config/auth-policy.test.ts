import assert from "node:assert/strict";
import test from "node:test";
import {
  AUTH_RATE_LIMIT,
  TRUSTED_IP_HEADERS,
  getAuthCookieAttributes,
} from "./auth-policy.js";

test("auth rate limiting stays enabled with production-safe sign-in rules", () => {
  assert.equal(AUTH_RATE_LIMIT.enabled, true);
  assert.ok(AUTH_RATE_LIMIT.window >= 60);

  const signIn = AUTH_RATE_LIMIT.customRules["/sign-in/email"];
  assert.ok(signIn);
  assert.ok(signIn.window >= 60, "window must be longer than the 10s default");
  assert.ok(signIn.max > 3, "must not keep the restrictive 3/10s default");
  assert.ok(signIn.max <= 20, "must still limit email/password brute force");

  for (const key of ["/sign-in/*", "/sign-up/email", "/change-password"]) {
    const rule = AUTH_RATE_LIMIT.customRules[key];
    assert.ok(rule, `${key} must have a bounded rule`);
    assert.ok(rule.max <= 20);
    assert.ok(rule.window >= 60);
  }
});

test("client IP is resolved only from a trusted single-value proxy header", () => {
  assert.deepEqual([...TRUSTED_IP_HEADERS], ["cf-connecting-ip"]);
  assert.equal(
    (TRUSTED_IP_HEADERS as readonly string[]).includes("x-forwarded-for"),
    false
  );
});

test("session cookies stay HttpOnly and use secure cross-site attributes in production", () => {
  assert.deepEqual(getAuthCookieAttributes(true), {
    httpOnly: true,
    secure: true,
    sameSite: "none",
  });
  assert.deepEqual(getAuthCookieAttributes(false), {
    httpOnly: true,
    secure: false,
    sameSite: "lax",
  });
});
