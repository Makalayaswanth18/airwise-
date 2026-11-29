"use strict";

/** Health profiles the user can pick; anything else is coerced to "general". */
const PROFILES = ["general", "child", "elderly", "asthma", "athlete", "pregnant"];

module.exports = {
  PORT: Number(process.env.PORT) || 8080,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || "",
  /** Used only when the ListModels call fails; otherwise models are discovered at runtime. */
  FALLBACK_MODELS: [process.env.GEMINI_MODEL, "gemini-flash-latest", "gemini-flash-lite-latest"].filter(Boolean),
  PROFILES,
  DEFAULT_CITY: "Hyderabad",
  MAX_CITY_LENGTH: 80,
  CACHE_TTL_MS: 10 * 60 * 1000,
  CACHE_MAX_ENTRIES: 200,
  MODEL_CACHE_TTL_MS: 10 * 60 * 1000,
  RATE_LIMIT: { max: 20, windowMs: 60 * 1000 },
  UPSTREAM_TIMEOUT_MS: 10 * 1000,
  GEMINI_TIMEOUT_MS: 12 * 1000,
  FORECAST_HOURS: 24,
};
