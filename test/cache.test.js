"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { TtlCache } = require("../src/cache");
const { createRateLimiter } = require("../src/rate-limit");

test("TtlCache expires entries after the TTL", () => {
  let t = 0;
  const cache = new TtlCache({ ttlMs: 100, maxEntries: 5, now: () => t });
  cache.set("a", 1);
  assert.strictEqual(cache.get("a"), 1);
  t = 100;
  assert.strictEqual(cache.get("a"), undefined);
  assert.strictEqual(cache.size, 0);
});

test("TtlCache evicts the oldest entry beyond maxEntries", () => {
  const cache = new TtlCache({ ttlMs: 1000, maxEntries: 2 });
  cache.set("a", 1);
  cache.set("b", 2);
  cache.set("c", 3);
  assert.strictEqual(cache.get("a"), undefined);
  assert.strictEqual(cache.get("c"), 3);
  assert.strictEqual(cache.size, 2);
});

function fakeRes() {
  return { headers: {}, set(k, v) { this.headers[k] = v; }, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; } };
}

test("rate limiter blocks after max requests and recovers after the window", () => {
  let t = 0;
  const limiter = createRateLimiter({ max: 2, windowMs: 1000, now: () => t });
  const run = () => { const res = fakeRes(); let passed = false; limiter({ ip: "1.1.1.1" }, res, () => { passed = true; }); return { res, passed }; };
  assert.ok(run().passed);
  assert.ok(run().passed);
  const blocked = run();
  assert.strictEqual(blocked.passed, false);
  assert.strictEqual(blocked.res.code, 429);
  assert.strictEqual(blocked.res.headers["Retry-After"], "1");
  t = 1500;
  assert.ok(run().passed);
});

test("rate limiter tracks clients independently", () => {
  const limiter = createRateLimiter({ max: 1, windowMs: 1000 });
  const pass = (ip) => { let ok = false; limiter({ ip }, fakeRes(), () => { ok = true; }); return ok; };
  assert.ok(pass("a"));
  assert.ok(pass("b"));
  assert.strictEqual(pass("a"), false);
});
