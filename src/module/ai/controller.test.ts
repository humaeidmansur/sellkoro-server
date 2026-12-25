import assert from "node:assert/strict";
import test from "node:test";
import type { GoogleGenAI } from "@google/genai";
import { DEFAULT_GEMINI_MODEL } from "./gemini.js";
import { generateAssistantReply, redactInternalIds } from "./controller.js";

const ID = "6b2c2795b3321a157091b5bb";

function stubAI(respond: (model: string) => string | Error): GoogleGenAI {
  return {
    models: {
      generateContent: async ({ model }: { model: string }) => {
        const result = respond(model);
        if (result instanceof Error) throw result;
        return { text: result };
      },
    },
  } as unknown as GoogleGenAI;
}

test("assistant replies never expose internal MongoDB IDs", () => {
  const raw = [
    `**Apple iPhone 13 (128GB, Midnight)** (product ID: ${ID}) — $450`,
    `- ID: ${ID} — Great condition`,
    `Check ${ID} for details.`,
  ].join("\n");

  const redacted = redactInternalIds(raw);
  assert.equal(redacted.includes(ID), false);
  assert.equal(/\b[a-f0-9]{24}\b/i.test(redacted), false);
  assert.match(redacted, /Apple iPhone 13/);
});

test("generateAssistantReply redacts IDs on the primary model path", async () => {
  const previous = process.env.GEMINI_MODEL;
  process.env.GEMINI_MODEL = DEFAULT_GEMINI_MODEL;
  try {
    const answer = await generateAssistantReply(
      "Find a phone",
      [],
      [],
      stubAI(() => `**Apple iPhone 13** (ID: ${ID}) — $450, good condition.`)
    );
    assert.equal(answer.includes(ID), false);
    assert.match(answer, /\*\*Apple iPhone 13\*\*/);
  } finally {
    if (previous === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previous;
  }
});

test("generateAssistantReply redacts IDs after a 404 model fallback", async () => {
  const previous = process.env.GEMINI_MODEL;
  process.env.GEMINI_MODEL = "gemini-unavailable-test-model";
  const requested: string[] = [];
  try {
    const answer = await generateAssistantReply(
      "Find a phone",
      [],
      [],
      stubAI((model) => {
        requested.push(model);
        return model === "gemini-unavailable-test-model"
          ? new Error("404 model is no longer available")
          : `- Great condition (product id: ${ID})`;
      })
    );
    assert.deepEqual(requested, ["gemini-unavailable-test-model", DEFAULT_GEMINI_MODEL]);
    assert.equal(answer.includes(ID), false);
    assert.match(answer, /Great condition/);
  } finally {
    if (previous === undefined) delete process.env.GEMINI_MODEL;
    else process.env.GEMINI_MODEL = previous;
  }
});
