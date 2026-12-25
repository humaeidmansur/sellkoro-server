import assert from "node:assert/strict";
import test from "node:test";
import verifyOfficialIdRoute from "./verify-official-id-route.js";

interface RouteLayer {
  route?: {
    path?: string;
    stack: Array<{ name?: string }>;
  };
}

test("verify-official-id route parses JSON bodies before auth handlers", () => {
  const layers = (verifyOfficialIdRoute as unknown as { stack: RouteLayer[] }).stack;
  const layer = layers.find((item) => item.route?.path === "/api/auth/verify-official-id");
  assert.ok(layer, "expected a route layer for /api/auth/verify-official-id");
  assert.ok(layer.route, "route layer is missing its route");
  const names = layer.route.stack.map((item) => item.name);
  assert.equal(names[0], "jsonParser");
  assert.ok(names.includes("verifyToken"));
  assert.ok(names.includes("verifyOfficialId"));
});
