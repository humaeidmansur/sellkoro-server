import { GoogleGenAI } from "@google/genai";

let client: GoogleGenAI | undefined;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("Gemini is not configured");
  }
  if (!client) {
    const rawTimeout = Number(process.env.GEMINI_REQUEST_TIMEOUT_MS ?? 15_000);
    const timeout =
      Number.isSafeInteger(rawTimeout) && rawTimeout >= 250 && rawTimeout <= 60_000
        ? rawTimeout
        : 15_000;
    client = new GoogleGenAI({
      apiKey,
      httpOptions: { timeout },
    });
  }
  return client;
}

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export function getGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function isGeminiModelNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const message = "message" in error && typeof error.message === "string" ? error.message : "";
  return /404|NOT_FOUND|is no longer available/i.test(message);
}
