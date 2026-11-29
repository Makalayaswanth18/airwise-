"use strict";
const { FALLBACK_MODELS, GEMINI_TIMEOUT_MS, MODEL_CACHE_TTL_MS } = require("./config");

const API_BASE = "https://generativelanguage.googleapis.com/v1beta";
const EXCLUDED_MODELS = /image|tts|audio|live|robotics|computer|embedding|native|thinking|exp/;
const MAX_MODELS = 5;
const PROBE_MODELS = 3;
const RETRYABLE_STATUS = [429, 503];

/**
 * Choose usable text models from a ListModels response, preferring "-latest" aliases
 * and non-lite variants.
 * @param {{name: string, supportedGenerationMethods?: string[]}[]} list
 * @returns {string[]}
 */
function pickModels(list) {
  const rank = (name) => (/latest/.test(name) ? 0 : 2) + (/lite/.test(name) ? 1 : 0);
  return list
    .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map((m) => String(m.name).replace("models/", ""))
    .filter((name) => /flash/.test(name) && !EXCLUDED_MODELS.test(name))
    .sort((a, b) => rank(a) - rank(b) || b.localeCompare(a))
    .slice(0, MAX_MODELS);
}

/** @returns {string} prompt asking for a strict JSON advice object */
function buildPrompt({ place, aqi, band, pollutants, profile, bestHour }) {
  return `You are an urban air quality advisor for Indian cities. Be specific, practical and brief. No medical diagnosis.
Location: ${place}. Current US AQI: ${aqi} (${band.label}). Pollutants (ug/m3): ${JSON.stringify(pollutants)}.
Person affected: ${profile}. Lowest-AQI hour today: ${bestHour}.
Return JSON only with keys: summary (1 sentence), health_risk (1-2 sentences tailored to the person affected), routines (array of exactly 3 low-emission daily routine suggestions for city life, each under 22 words), indoor_hacks (array of exactly 3 indoor air tips, each under 22 words), best_time_note (1 sentence on when to go outside).`;
}

const isStringList = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "string");

/**
 * Validate and normalise the model's JSON reply.
 * @param {string} text
 * @throws {Error} when the reply is not the expected shape
 */
function parseAdvice(text) {
  const out = JSON.parse(text);
  if (typeof out.summary !== "string" || typeof out.health_risk !== "string" ||
      !isStringList(out.routines) || !isStringList(out.indoor_hacks)) {
    throw new Error("bad_shape");
  }
  return {
    summary: out.summary,
    health_risk: out.health_risk,
    routines: out.routines.slice(0, 3),
    indoor_hacks: out.indoor_hacks.slice(0, 3),
    best_time_note: typeof out.best_time_note === "string" ? out.best_time_note : "",
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Create a Gemini client bound to one API key.
 * @param {{apiKey: string, fetchFn?: Function, retryDelayMs?: number, now?: () => number}} options
 */
function createGeminiClient({ apiKey, fetchFn = (...args) => globalThis.fetch(...args), retryDelayMs = 800, now = Date.now }) {
  let modelCache = { at: 0, list: [] };

  const post = (model, body) =>
    fetchFn(`${API_BASE}/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
    });

  /** Models this key can use, discovered via ListModels and cached. */
  async function getModels() {
    if (modelCache.list.length && now() - modelCache.at < MODEL_CACHE_TTL_MS) return modelCache.list;
    try {
      const res = await fetchFn(`${API_BASE}/models?pageSize=200`, {
        headers: { "x-goog-api-key": apiKey },
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const picked = pickModels((await res.json()).models || []);
        if (picked.length) {
          modelCache = { at: now(), list: picked };
          return picked;
        }
      }
    } catch {
      // fall through to the static list
    }
    return FALLBACK_MODELS;
  }

  const requestBody = (model, prompt) => {
    const generationConfig = { responseMimeType: "application/json", temperature: 0.4 };
    if (model.startsWith("gemini-2.5")) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    return { contents: [{ parts: [{ text: prompt }] }], generationConfig };
  };

  /**
   * Ask Gemini for advice, trying each available model and retrying once on overload.
   * @returns {Promise<{ok: true, advice: object} | {ok: false, reason: string}>}
   */
  async function advise(context) {
    if (!apiKey) return { ok: false, reason: "no_api_key_set" };
    const prompt = buildPrompt(context);
    const reasons = [];
    for (const model of await getModels()) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await post(model, requestBody(model, prompt));
          if (RETRYABLE_STATUS.includes(res.status)) {
            reasons.push(`${model}:${res.status}`);
            if (attempt === 0) await sleep(retryDelayMs);
            continue;
          }
          if (!res.ok) {
            reasons.push(`${model}:${res.status}`);
            break;
          }
          const data = await res.json();
          return { ok: true, advice: parseAdvice(data.candidates[0].content.parts[0].text) };
        } catch (err) {
          reasons.push(`${model}:${err.name || "error"}`);
          break;
        }
      }
    }
    return { ok: false, reason: reasons.join(", ") || "no_models_available" };
  }

  /** Diagnostics: which models exist and whether they answer right now. */
  async function probe() {
    const available = await getModels();
    const models = [];
    for (const model of available.slice(0, PROBE_MODELS)) {
      try {
        const res = await post(model, { contents: [{ parts: [{ text: "Reply with the word OK" }] }] });
        models.push({ model, status: res.status });
      } catch (err) {
        models.push({ model, status: err.name || "error" });
      }
    }
    return { available, models };
  }

  return { getModels, advise, probe };
}

module.exports = { createGeminiClient, pickModels, buildPrompt, parseAdvice };
