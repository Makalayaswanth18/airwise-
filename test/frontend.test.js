"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { escapeHtml, aqiToPercent, renderResults, chartBars } = require("../public/app");
const { fallback } = require("../src/fallback");

const hours = [{ time: "2026-11-26T07:00", aqi: 40 }, { time: "2026-11-26T08:00", aqi: 80 }];
const sample = (advice) => ({
  aqi: 85, band: { key: "moderate", label: "Moderate" }, place: "Hyderabad, India", bestHour: "07:00", hours,
  pollutants: { pm2_5: 41, pm10: 42, no2: null, o3: 74 }, advice,
});

test("escapeHtml() neutralises markup", () => {
  assert.strictEqual(escapeHtml(`<img src=x onerror="a">&'`), "&lt;img src=x onerror=&quot;a&quot;&gt;&amp;&#39;");
});

test("aqiToPercent() scales to 0-400 and clamps", () => {
  assert.strictEqual(aqiToPercent(0), 0);
  assert.strictEqual(aqiToPercent(200), 50);
  assert.strictEqual(aqiToPercent(900), 100);
  assert.strictEqual(aqiToPercent(-5), 0);
});

test("chartBars() highlights only the best hour", () => {
  const html = chartBars(hours, "07:00");
  assert.strictEqual((html.match(/class="bar best"/g) || []).length, 1);
  assert.strictEqual((html.match(/class="bar"/g) || []).length, 1);
});

test("renderResults() labels rule-based advice and exposes accessible markup", () => {
  const html = renderResults(sample(fallback({ key: "moderate" })));
  assert.match(html, /Rule-based advice/);
  assert.match(html, /role="meter"/);
  assert.match(html, /aria-valuenow="85"/);
  assert.match(html, /<details>/);
  assert.match(html, /NO&#8322; n\/a/);
});

test("renderResults() labels AI advice and escapes model output", () => {
  const advice = { ...fallback({ key: "moderate" }), source: "gemini", summary: "<script>alert(1)</script>" };
  const html = renderResults(sample(advice));
  assert.match(html, /AI-generated advice \(Gemini\)/);
  assert.ok(!html.includes("<script>"));
});
