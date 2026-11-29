"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { band, nextHours, bestHour, geocode, fetchAirQuality } = require("../src/aqi");
const { mockFetch, upstream, airPayload, jsonResponse } = require("./helpers");

test("band() maps every AQI boundary to the right US category", () => {
  const cases = [[0, "good"], [50, "good"], [51, "moderate"], [100, "moderate"], [101, "sensitive"],
    [150, "sensitive"], [151, "unhealthy"], [200, "unhealthy"], [201, "veryunhealthy"], [300, "veryunhealthy"], [301, "hazardous"]];
  for (const [aqi, key] of cases) assert.strictEqual(band(aqi).key, key, `AQI ${aqi}`);
});

test("nextHours() starts at the current hour and returns at most 24 values", () => {
  const data = airPayload();
  data.current.time = "2026-11-26T05:00";
  const hours = nextHours(data);
  assert.strictEqual(hours.length, 24);
  assert.strictEqual(hours[0].time, "2026-11-26T05:00");
});

test("nextHours() falls back to the first hour when the current time is unknown", () => {
  const data = airPayload();
  data.current.time = "9999-01-01T00:00";
  assert.strictEqual(nextHours(data)[0].time, data.hourly.time[0]);
});

test("bestHour() picks the lowest AQI and handles an empty forecast", () => {
  const hours = [{ time: "2026-11-26T03:00", aqi: 90 }, { time: "2026-11-26T04:00", aqi: 40 }, { time: "2026-11-26T05:00", aqi: 70 }];
  assert.deepStrictEqual(bestHour(hours), { label: "04:00", aqi: 40 });
  assert.deepStrictEqual(bestHour([]), { label: "n/a", aqi: null });
});

test("geocode() returns a readable place name", async () => {
  const restore = mockFetch(upstream().handler);
  try {
    const result = await geocode("Hyderabad");
    assert.strictEqual(result.place, "Hyderabad, Telangana, India");
  } finally { restore(); }
});

test("geocode() raises a 404 for unknown places", async () => {
  const restore = mockFetch(upstream({ geocodeHit: null }).handler);
  try {
    await assert.rejects(() => geocode("nowhere"), (err) => err.status === 404 && /Couldn't find/.test(err.message));
  } finally { restore(); }
});

test("fetchAirQuality() rounds AQI and exposes pollutants", async () => {
  const restore = mockFetch(upstream({ aqi: 160.4 }).handler);
  try {
    const air = await fetchAirQuality({ latitude: 1, longitude: 2 });
    assert.strictEqual(air.aqi, 160);
    assert.strictEqual(air.pollutants.no2, 20);
    assert.strictEqual(air.hours.length, 24);
  } finally { restore(); }
});

test("fetchAirQuality() raises a 502 when the provider has no current data", async () => {
  const restore = mockFetch((url) => (url.includes("air-quality") ? jsonResponse({}) : null));
  try {
    await assert.rejects(() => fetchAirQuality({ latitude: 1, longitude: 2 }), (err) => err.status === 502);
  } finally { restore(); }
});

test("fetchAirQuality() raises a 502 when the provider is down", async () => {
  const restore = mockFetch(() => jsonResponse({}, 500));
  try {
    await assert.rejects(() => fetchAirQuality({ latitude: 1, longitude: 2 }), (err) => err.status === 502);
  } finally { restore(); }
});
