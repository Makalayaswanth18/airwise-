"use strict";
const path = require("path");
const express = require("express");
const config = require("./config");
const { parseAirQuery, buildAirReport } = require("./air-report");
const { createGeminiClient } = require("./gemini");
const { TtlCache } = require("./cache");
const { createRateLimiter } = require("./rate-limit");
const { HttpError } = require("./errors");

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src https://fonts.gstatic.com",
  "img-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

function securityHeaders(_req, res, next) {
  res.set({
    "Content-Security-Policy": CONTENT_SECURITY_POLICY,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "geolocation=(), camera=(), microphone=()",
  });
  next();
}

const asyncHandler = (fn) => (req, res, next) => fn(req, res).catch(next);

/**
 * Build the Express application. Every dependency is injectable so tests get isolated state.
 * @param {object} [options]
 * @param {string} [options.geminiApiKey]
 * @param {{max: number, windowMs: number}} [options.rateLimit]
 * @param {number} [options.cacheTtlMs]
 * @param {object} [options.gemini] Gemini client override
 * @param {{error: Function}} [options.logger]
 */
function createApp(options = {}) {
  const {
    geminiApiKey = config.GEMINI_API_KEY,
    rateLimit = config.RATE_LIMIT,
    cacheTtlMs = config.CACHE_TTL_MS,
    gemini = createGeminiClient({ apiKey: geminiApiKey }),
    logger = console,
  } = options;

  const cache = new TtlCache({ ttlMs: cacheTtlMs, maxEntries: config.CACHE_MAX_ENTRIES });
  const app = express();

  app.disable("x-powered-by");
  app.set("trust proxy", 1); // behind Render's proxy: rate-limit per real client, not per proxy
  app.use(securityHeaders);
  app.use(express.static(path.join(__dirname, "..", "public")));
  app.use("/api", createRateLimiter(rateLimit));

  app.get("/api/air", asyncHandler(async (req, res) => {
    const query = parseAirQuery(req.query);
    const cacheKey = `${query.city.toLowerCase()}|${query.profile}`;
    const cached = cache.get(cacheKey);
    if (cached) return res.json(cached);

    const report = await buildAirReport(query, gemini);
    if (!report.aiAnswered && geminiApiKey) logger.error("Gemini failed:", report.reason);
    if (report.aiAnswered) cache.set(cacheKey, report.payload); // never cache degraded answers
    return res.json(report.payload);
  }));

  app.get("/api/status", asyncHandler(async (_req, res) => {
    if (!geminiApiKey) return res.json({ keyPresent: false, models: [] });
    return res.json({ keyPresent: true, ...(await gemini.probe()) });
  }));

  app.get("/healthz", (_req, res) => res.send("ok"));

  // Express identifies error handlers by their four-argument signature
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    logger.error(err);
    return res.status(500).json({ error: "Couldn't fetch air data. Check your connection and try again." });
  });

  return app;
}

module.exports = { createApp, CONTENT_SECURITY_POLICY };
