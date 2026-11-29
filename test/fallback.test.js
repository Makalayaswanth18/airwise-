"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { fallback } = require("../src/fallback");

const BANDS = ["good", "moderate", "sensitive", "unhealthy", "veryunhealthy", "hazardous"];

test("fallback() always returns 3 routines, 3 indoor hacks and the rules source", () => {
  for (const key of BANDS) {
    const advice = fallback({ key });
    assert.strictEqual(advice.routines.length, 3);
    assert.strictEqual(advice.indoor_hacks.length, 3);
    assert.strictEqual(advice.source, "rules");
  }
});

test("fallback() summary matches each AQI band", () => {
  assert.match(fallback({ key: "good" }).summary, /clean/);
  assert.match(fallback({ key: "sensitive" }).summary, /Sensitive groups/);
  assert.match(fallback({ key: "hazardous" }).summary, /Hazardous/);
});

test("fallback() tailors the health note to the profile", () => {
  assert.match(fallback({ key: "unhealthy" }, "asthma").health_risk, /inhaler/);
  assert.match(fallback({ key: "unhealthy" }, "child").health_risk, /Children/);
  assert.doesNotMatch(fallback({ key: "unhealthy" }, "general").health_risk, /inhaler|Children/);
});

test("fallback() copes with an unknown band or profile", () => {
  const advice = fallback({ key: "mystery" }, "nobody");
  assert.ok(advice.summary.length > 0);
  assert.ok(advice.health_risk.length > 0);
});
