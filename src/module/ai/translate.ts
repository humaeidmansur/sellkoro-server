import type { Request, Response } from "express";
import type { GoogleGenAI } from "@google/genai";
import { getGeminiClient, getGeminiModel, isGeminiModelNotFoundError, DEFAULT_GEMINI_MODEL } from "./gemini.js";

type TargetLang = "bn" | "de";
const MAX_TEXTS = 40;
const MAX_TEXT_LEN = 500;
const cache = new Map<string, { value: string; expiresAt: number }>();
const CACHE_TTL_MS = 1000 * 60 * 60 * 24; // 24h

function cacheKey(lang: TargetLang, text: string): string {
  return `${lang}::${text}`;
}

function getCached(lang: TargetLang, text: string): string | undefined {
  const entry = cache.get(cacheKey(lang, text));
  if (!entry) return undefined;
  if (entry.expiresAt < Date.now()) { cache.delete(cacheKey(lang, text)); return undefined; }
  return entry.value;
}

function setCached(lang: TargetLang, text: string, value: string): void {
  cache.set(cacheKey(lang, text), { value, expiresAt: Date.now() + CACHE_TTL_MS });
  if (cache.size > 5000) {
    const now = Date.now();
    for (const [k, v] of cache) { if (v.expiresAt < now) cache.delete(k); }
    if (cache.size > 5000) {
      let i = 0;
      for (const k of cache.keys()) { cache.delete(k); if (++i > 1000) break; }
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export async function translateTexts(req: Request, res: Response): Promise<void> {
  if (!isRecord(req.body)) {
    res.status(400).json({ success: false, message: "Invalid request body" });
    return;
  }
  const target = req.body.target;
  if (target !== "bn" && target !== "de") {
    res.status(400).json({ success: false, message: "Unsupported target language" });
    return;
  }
  const rawTexts = req.body.texts;
  if (!Array.isArray(rawTexts) || rawTexts.length === 0 || rawTexts.length > MAX_TEXTS) {
    res.status(400).json({ success: false, message: "texts must be a non-empty array" });
    return;
  }
  const texts: string[] = [];
  for (const t of rawTexts) {
    if (typeof t !== "string") { res.status(400).json({ success: false, message: "Each text must be a string" }); return; }
    const trimmed = t.slice(0, MAX_TEXT_LEN);
    texts.push(trimmed);
  }

  const result: string[] = new Array(texts.length);
  const missing: { index: number; text: string }[] = [];
  for (let i = 0; i < texts.length; i++) {
    const text = texts[i];
    if (!text.trim()) { result[i] = text; continue; }
    const cached = getCached(target, text);
    if (cached !== undefined) { result[i] = cached; } else { missing.push({ index: i, text }); }
  }

  if (missing.length === 0) {
    res.status(200).json({ success: true, data: { translations: result } });
    return;
  }

  let client: GoogleGenAI;
  try {
    client = getGeminiClient();
  } catch {
    for (const m of missing) result[m.index] = m.text;
    res.status(200).json({ success: true, data: { translations: result, degraded: true } });
    return;
  }

  const langName = target === "bn" ? "Bangla (Bengali)" : "German";
  const tone = target === "bn"
    ? "Use natural, professional, formal Bangla (প্রমিত ও মার্জিত বাংলা). Avoid literal word-for-word translation, colloquial phrasing, and awkward machine-translated expressions. Keep the meaning and context accurate."
    : "Use natural, clear, professional German. Avoid literal word-for-word translation.";
  const prompt = `Translate each item to ${langName}. ${tone} Return ONLY a JSON array of strings in the same order. Preserve brand names (SellKoro), product model numbers, email addresses, URLs, currency symbols, and numbers. Do not translate technical identifiers.\n\n${JSON.stringify(missing.map((m) => m.text))}`;

  async function request(model: string) {
    return await client.models.generateContent({
      model,
      contents: prompt,
      config: {
        temperature: 0.1,
        responseMimeType: "application/json",
      },
    });
  }

  try {
    const configured = getGeminiModel();
    let response;
    try {
      response = await request(configured);
    } catch (err) {
      if (configured !== DEFAULT_GEMINI_MODEL && isGeminiModelNotFoundError(err)) {
        response = await request(DEFAULT_GEMINI_MODEL);
      } else {
        throw err;
      }
    }
    const raw = (response.text ?? "").trim();
    let parsed: unknown;
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
    const arr = Array.isArray(parsed) ? parsed : null;
    for (let i = 0; i < missing.length; i++) {
      const translated = arr && typeof arr[i] === "string" ? (arr[i] as string) : missing[i].text;
      result[missing[i].index] = translated;
      setCached(target, missing[i].text, translated);
    }
    res.status(200).json({ success: true, data: { translations: result } });
  } catch {
    for (const m of missing) result[m.index] = result[m.index] ?? m.text;
    for (let i = 0; i < result.length; i++) if (typeof result[i] !== "string") result[i] = texts[i];
    res.status(200).json({ success: true, data: { translations: result, degraded: true } });
  }
}
