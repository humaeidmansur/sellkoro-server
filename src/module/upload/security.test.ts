import assert from "node:assert/strict";
import test from "node:test";
import express from "express";
import { ObjectId } from "mongodb";
import { imageUpload, isValidImageBuffer } from "./middleware.js";
import { ownerMatches } from "./controller.js";

// Minimal 1x1 PNG signature + valid PNG payload.
const PNG_BUFFER = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c6360000002000001e221bc330000000049454e44ae426082",
  "hex"
);

async function withUploadServer(
  maxBytes: number,
  field: string,
  run: (url: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.post("/test", imageUpload(maxBytes, field), (_req, res) => res.status(201).json({ ok: true }));
  const server = app.listen(0);
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Could not start test server");
    await run(`http://127.0.0.1:${address.port}/test`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function uploadForm(field: string, bytes: Buffer, filename: string, type: string): FormData {
  const form = new FormData();
  form.append(field, new Blob([Uint8Array.from(bytes)], { type }), filename);
  return form;
}

test("upload middleware enforces MIME and file signature agreement", async () => {
  assert.equal(await isValidImageBuffer(PNG_BUFFER, "image/png"), true);
  assert.equal(await isValidImageBuffer(PNG_BUFFER, "image/jpeg"), false);
  assert.equal(await isValidImageBuffer(Buffer.from("not an image"), "image/png"), false);

  await withUploadServer(3 * 1024 * 1024, "image", async (url) => {
    const ok = await fetch(url, { method: "POST", body: uploadForm("image", PNG_BUFFER, "pic.png", "image/png") });
    assert.equal(ok.status, 201);

    const mismatch = await fetch(url, { method: "POST", body: uploadForm("image", PNG_BUFFER, "pic.jpg", "image/jpeg") });
    assert.equal(mismatch.status, 400);

    const fake = await fetch(url, { method: "POST", body: uploadForm("image", Buffer.from("text"), "pic.png", "image/png") });
    assert.equal(fake.status, 400);
  });
});

test("upload middleware rejects oversized files before storage", async () => {
  const oversized = Buffer.concat([PNG_BUFFER, Buffer.alloc(128)]);
  await withUploadServer(64, "image", async (url) => {
    const response = await fetch(url, { method: "POST", body: uploadForm("image", oversized, "big.png", "image/png") });
    assert.equal(response.status, 413);
  });
});

test("listing image ownership matches only the stored seller ID", () => {
  const owner = new ObjectId().toHexString();
  assert.equal(ownerMatches(new ObjectId(owner), owner), true);
  assert.equal(ownerMatches(owner, owner), true);
  assert.equal(ownerMatches(new ObjectId().toHexString(), owner), false);
  assert.equal(ownerMatches(null, owner), false);
});
