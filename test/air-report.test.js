"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { parseAirQuery, buildAirReport } = require("../src/air-report");
const { mockFetch, upstream, GOOD_ADVICE } = require("./helpers");

const fakeGemini = (result) => ({ advise: async () => result });

test("parseAirQuery() defaults the city and trims input", () => {
  assert.deepStrictEqual(parseAirQuery({}), { city: "Hyderabad", profile: "general" });
  assert.strictEqual(parseAirQuery({ city: "  Delhi  " }).city, "Delhi");
  assert.strictEqual(parseAirQuery({ city: "x".repeat(200) }).city.length, 80);
});

test("parseAirQuery() rejects a blank city and coerces unknown profiles", () => {
  assert.throws(() => parseAirQuery({ city: "   " }), (err) => err.status === 400);
  assert.strictEqual(parseAirQuery({ profile: "wizard" }).profile, "general");
  assert.strictEqual(parseAirQuery({ profile: "asthma" }).profile, "asthma");
});

test("buildAirReport() uses Gemini advice when available", async () => {
  const restore = mockFetch(upstream({ aqi: 85 }).handler);
  try {
    const report = await buildAirReport({ city: "Hyderabad", profile: "child" }, fakeGemini({ ok: true, advice: GOOD_ADVICE }));
    assert.strictEqual(report.aiAnswered, true);
    assert.strictEqual(report.payload.advice.source, "gemini");
    assert.strictEqual(report.payload.band.key, "moderate");
    assert.strictEqual(report.payload.profile, "child");
  } finally { restore(); }
});

test("buildAirReport() falls back to labelled rule-based advice and keeps the reason", async () => {
  const restore = mockFetch(upstream({ aqi: 160 }).handler);
  try {
    const report = await buildAirReport({ city: "Hyderabad", profile: "asthma" }, fakeGemini({ ok: false, reason: "m:503" }));
    assert.strictEqual(report.aiAnswered, false);
    assert.strictEqual(report.payload.advice.source, "rules");
    assert.strictEqual(report.payload.advice.reason, "m:503");
    assert.match(report.payload.advice.health_risk, /inhaler/);
  } finally { restore(); }
});

test("buildAirReport() propagates 404 for unknown places", async () => {
  const restore = mockFetch(upstream({ geocodeHit: null }).handler);
  try {
    await assert.rejects(() => buildAirReport({ city: "zz", profile: "general" }, fakeGemini({ ok: false, reason: "" })), (err) => err.status === 404);
  } finally { restore(); }
});
