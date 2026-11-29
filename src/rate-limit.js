"use strict";

const PRUNE_THRESHOLD = 1000;

/**
 * Sliding-window rate limiter keyed by client IP.
 * @param {{max: number, windowMs: number, now?: () => number}} options
 * @returns {import("express").RequestHandler}
 */
function createRateLimiter({ max, windowMs, now = Date.now }) {
  const hits = new Map();

  const prune = (t) => {
    for (const [ip, stamps] of hits) {
      if (t - stamps[stamps.length - 1] >= windowMs) hits.delete(ip);
    }
  };

  return function rateLimit(req, res, next) {
    const t = now();
    const recent = (hits.get(req.ip) || []).filter((stamp) => t - stamp < windowMs);
    if (recent.length >= max) {
      res.set("Retry-After", String(Math.ceil(windowMs / 1000)));
      return res.status(429).json({ error: "Too many requests. Wait a minute and try again." });
    }
    recent.push(t);
    hits.set(req.ip, recent);
    if (hits.size > PRUNE_THRESHOLD) prune(t);
    return next();
  };
}

module.exports = { createRateLimiter };
