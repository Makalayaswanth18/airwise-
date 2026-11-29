"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { JSDOM } = require("jsdom");
const { createRenderer, aqiToPercent } = require("../public/render");
const { fallback } = require("../src/fallback");

const doc = new JSDOM("<!doctype html><body></body>").window.document;
const renderer = createRenderer(doc);

const hours = Array.from({ length: 24 }, (_, i) => ({ time: `2026-11-26T${String(i).padStart(2, "0")}:00`, aqi: 100 + i }));
const sample = (advice, overrides = {}) => ({
  aqi: 85, band: { key: "moderate", label: "Moderate" }, place: "Hyderabad, India", bestHour: "07:00", hours,
  pollutants: { pm2_5: 41, pm10: 42, no2: null, o3: 74 }, advice, ...overrides,
});
const mount = (data) => { const host = doc.createElement("div"); host.append(renderer.renderResults(data)); return host; };

test("aqiToPercent() scales to 0-400 and clamps", () => {
  assert.strictEqual(aqiToPercent(0), 0);
  assert.strictEqual(aqiToPercent(200), 50);
  assert.strictEqual(aqiToPercent(900), 100);
  assert.strictEqual(aqiToPercent(-5), 0);
});

test("rule-based advice is labelled and the scale is an accessible meter", () => {
  const host = mount(sample(fallback({ key: "moderate" })));
  assert.strictEqual(host.querySelector(".badge").textContent, "Rule-based advice");
  const meter = host.querySelector("[role=meter]");
  assert.strictEqual(meter.getAttribute("aria-valuenow"), "85");
  assert.match(meter.getAttribute("aria-valuetext"), /Moderate/);
  assert.strictEqual(host.querySelector(".pin").style.left, "21.25%");
});

test("AI advice is labelled as Gemini", () => {
  const host = mount(sample({ ...fallback({ key: "moderate" }), source: "gemini" }));
  assert.match(host.querySelector(".badge").textContent, /Gemini/);
});

test("the hour chart highlights only the best hour and has a table alternative", () => {
  const host = mount(sample(fallback({ key: "moderate" })));
  assert.strictEqual(host.querySelectorAll(".bar").length, 24);
  assert.strictEqual(host.querySelectorAll(".bar.best").length, 1);
  assert.strictEqual(host.querySelectorAll("details tbody tr").length, 24);
  assert.match(host.querySelector("[role=img]").getAttribute("aria-label"), /07:00/);
});

test("lists render three routines and three indoor tips", () => {
  const host = mount(sample(fallback({ key: "moderate" })));
  assert.strictEqual(host.querySelectorAll("#h-routines ~ ul li").length, 3);
  assert.strictEqual(host.querySelectorAll("#h-indoor ~ ul li").length, 3);
});

test("missing pollutant values show n/a", () => {
  const host = mount(sample(fallback({ key: "moderate" })));
  assert.match(host.querySelector(".pol").textContent, /NO₂ n\/a/);
});

test("model output is shown as text and never parsed as markup", () => {
  const advice = { ...fallback({ key: "moderate" }), source: "gemini", summary: "<img src=x onerror=alert(1)>", routines: ["<b>bold</b>", "b", "c"] };
  const host = mount(sample(advice));
  assert.strictEqual(host.querySelector(".summary").textContent, "<img src=x onerror=alert(1)>");
  assert.strictEqual(host.querySelectorAll("img").length, 0);
  assert.strictEqual(host.querySelectorAll("li b").length, 0);
});

test("errors render in an alert region", () => {
  const node = renderer.renderError("Couldn't find it.");
  assert.strictEqual(node.getAttribute("role"), "alert");
  assert.strictEqual(node.textContent, "Couldn't find it.");
});
