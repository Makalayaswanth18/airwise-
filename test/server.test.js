"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { createApp } = require("../src/app");
const { mockFetch, withServer, upstream, jsonResponse, GOOD_ADVICE, silentLogger } = require("./helpers");

const appOptions = (extra = {}) => ({ geminiApiKey: "", logger: silentLogger, ...extra });
const get = async (base, path) => { const res = await fetch(base + path); return { status: res.status, body: await res.json(), headers: res.headers }; };

async function withUpstream(options, fn, appExtra) {
  const { handler, calls } = upstream(options);
  const restore = mockFetch(handler);
  try {
    return await withServer(createApp(appOptions(appExtra)), (base) => fn(base, calls));
  } finally { restore(); }
}

test("GET /api/air returns AQI, band and labelled rule-based advice without a key", () =>
  withUpstream({}, async (base) => {
    const { status, body } = await get(base, "/api/air?city=Hyderabad&profile=asthma");
    assert.strictEqual(status, 200);
    assert.strictEqual(body.aqi, 160);
    assert.strictEqual(body.band.key, "unhealthy");
    assert.strictEqual(body.bestHour, "00:00");
    assert.strictEqual(body.hours.length, 24);
    assert.strictEqual(body.advice.source, "rules");
    assert.strictEqual(body.advice.reason, "no_api_key_set");
    assert.match(body.advice.health_risk, /inhaler/);
  }));

test("GET /api/air defaults to Hyderabad when no city is given", () =>
  withUpstream({}, async (base, calls) => {
    await get(base, "/api/air");
    assert.ok(calls[0].includes("name=Hyderabad"));
  }));

test("GET /api/air rejects a blank city with 400", () =>
  withUpstream({}, async (base) => {
    const { status, body } = await get(base, "/api/air?city=%20%20");
    assert.strictEqual(status, 400);
    assert.match(body.error, /Enter a city/);
  }));

test("GET /api/air truncates very long city names", () =>
  withUpstream({}, async (base, calls) => {
    await get(base, `/api/air?city=${"a".repeat(300)}`);
    assert.ok(calls[0].includes(`name=${"a".repeat(80)}&`));
  }));

test("GET /api/air returns 404 for an unknown place", () =>
  withUpstream({ geocodeHit: null }, async (base) => {
    const { status, body } = await get(base, "/api/air?city=nowhere");
    assert.strictEqual(status, 404);
    assert.match(body.error, /Couldn't find/);
  }));

test("GET /api/air coerces an invalid profile to general", () =>
  withUpstream({}, async (base) => {
    const { body } = await get(base, "/api/air?city=Hyderabad&profile=%3Cscript%3E");
    assert.strictEqual(body.profile, "general");
  }));

test("GET /api/air returns a safe 500 when something unexpected fails", async () => {
  const restore = mockFetch(() => { throw new Error("boom"); });
  try {
    await withServer(createApp(appOptions()), async (base) => {
      const { status, body } = await get(base, "/api/air?city=Hyderabad");
      assert.strictEqual(status, 500);
      assert.ok(!/boom/.test(body.error));
    });
  } finally { restore(); }
});

test("API is rate limited per client", () =>
  withUpstream({}, async (base) => {
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await get(base, "/api/air?city=Hyderabad")).status);
    assert.deepStrictEqual(statuses, [200, 200, 429, 429]);
  }, { rateLimit: { max: 2, windowMs: 60000 } }));

test("Gemini answers are served as AI advice and cached", async () => {
  let geminiCalls = 0;
  const extra = (url) => {
    if (url.includes("/models?")) return jsonResponse({ models: [{ name: "models/gemini-flash-latest", supportedGenerationMethods: ["generateContent"] }] });
    if (url.includes(":generateContent")) {
      geminiCalls++;
      return jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify(GOOD_ADVICE) }] } }] });
    }
    return null;
  };
  await withUpstream({ extra }, async (base) => {
    const first = await get(base, "/api/air?city=Hyderabad&profile=child");
    const second = await get(base, "/api/air?city=hyderabad&profile=child");
    assert.strictEqual(first.body.advice.source, "gemini");
    assert.strictEqual(first.body.advice.routines.length, 3);
    assert.deepStrictEqual(second.body, first.body);
    assert.strictEqual(geminiCalls, 1);
  }, { geminiApiKey: "test-key" });
});

test("degraded answers are not cached, so a recovered AI is used next time", async () => {
  let attempts = 0;
  const extra = (url) => {
    if (url.includes("/models?")) return jsonResponse({ models: [{ name: "models/gemini-flash-latest", supportedGenerationMethods: ["generateContent"] }] });
    if (url.includes(":generateContent")) {
      attempts++;
      return attempts <= 1 ? jsonResponse({}, 500) : jsonResponse({ candidates: [{ content: { parts: [{ text: JSON.stringify(GOOD_ADVICE) }] } }] });
    }
    return null;
  };
  await withUpstream({ extra }, async (base) => {
    const first = await get(base, "/api/air?city=Hyderabad");
    const second = await get(base, "/api/air?city=Hyderabad");
    assert.strictEqual(first.body.advice.source, "rules");
    assert.match(first.body.advice.reason, /500/);
    assert.strictEqual(second.body.advice.source, "gemini");
  }, { geminiApiKey: "test-key" });
});

test("GET /api/status reports a missing key without leaking anything", () =>
  withUpstream({}, async (base) => {
    const { body } = await get(base, "/api/status");
    assert.deepStrictEqual(body, { keyPresent: false, models: [] });
  }));

test("GET /api/status probes models when a key is configured", async () => {
  const extra = (url) => {
    if (url.includes("/models?")) return jsonResponse({ models: [{ name: "models/gemini-flash-latest", supportedGenerationMethods: ["generateContent"] }] });
    if (url.includes(":generateContent")) return jsonResponse({}, 200);
    return null;
  };
  await withUpstream({ extra }, async (base) => {
    const { body } = await get(base, "/api/status");
    assert.strictEqual(body.keyPresent, true);
    assert.deepStrictEqual(body.models, [{ model: "gemini-flash-latest", status: 200 }]);
    assert.ok(!JSON.stringify(body).includes("test-key"));
  }, { geminiApiKey: "test-key" });
});

test("responses carry security headers and hide the framework", () =>
  withUpstream({}, async (base) => {
    const res = await fetch(`${base}/healthz`);
    assert.strictEqual(await res.text(), "ok");
    assert.strictEqual(res.headers.get("x-content-type-options"), "nosniff");
    assert.strictEqual(res.headers.get("x-frame-options"), "DENY");
    assert.match(res.headers.get("content-security-policy"), /script-src 'self'/);
    assert.strictEqual(res.headers.get("x-powered-by"), null);
  }));

test("static assets are served", () =>
  withUpstream({}, async (base) => {
    for (const file of ["/", "/styles.css", "/app.js"]) assert.strictEqual((await fetch(base + file)).status, 200, file);
  }));
