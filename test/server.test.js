const test = require("node:test");
const assert = require("node:assert");
const { app, band, fallback } = require("../server");

test("band() maps AQI to the correct US category", () => {
  assert.strictEqual(band(0).key, "good");
  assert.strictEqual(band(50).key, "good");
  assert.strictEqual(band(51).key, "moderate");
  assert.strictEqual(band(151).key, "unhealthy");
  assert.strictEqual(band(301).key, "hazardous");
});

test("fallback() returns 3 routines and 3 indoor hacks for every band", () => {
  for (const k of ["good", "moderate", "sensitive", "unhealthy", "veryunhealthy", "hazardous"]) {
    const f = fallback({ key: k });
    assert.strictEqual(f.routines.length, 3);
    assert.strictEqual(f.indoor_hacks.length, 3);
    assert.strictEqual(f.source, "rules");
  }
});

function mockFetch() {
  const real = global.fetch;
  global.fetch = async (url) => {
    const u = String(url);
    const ok = (o) => ({ ok: true, json: async () => o });
    if (u.includes("geocoding")) return ok(u.includes("nowhere") ? {} : { results: [{ name: "Hyderabad", admin1: "Telangana", country: "India", latitude: 17.4, longitude: 78.4 }] });
    if (u.includes("air-quality")) {
      const times = Array.from({ length: 48 }, (_, i) => `2026-11-26T${String(i % 24).padStart(2, "0")}:00`);
      return ok({ current: { time: times[0], us_aqi: 160, pm2_5: 70, pm10: 90, nitrogen_dioxide: 20, ozone: 30 }, hourly: { time: times, us_aqi: times.map((_, i) => 100 + (i % 24) * 5) } });
    }
    throw new Error("unexpected url " + u);
  };
  return () => (global.fetch = real);
}

async function call(path) {
  const server = app.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: r.status, body: await r.json() };
  } finally { server.close(); }
}

test("/api/air returns AQI, band and rule-based advice when Gemini is not configured", async () => {
  const realFetch = global.fetch;
  const localFetch = (u, o) => realFetch(u, o);
  const restore = mockFetch();
  const mocked = global.fetch;
  global.fetch = (u, o) => (String(u).startsWith("http://127.0.0.1") ? localFetch(u, o) : mocked(u, o));
  const r = await call("/api/air?city=Hyderabad&profile=asthma");
  global.fetch = realFetch; restore();
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.body.aqi, 160);
  assert.strictEqual(r.body.band.key, "unhealthy");
  assert.strictEqual(r.body.bestHour, "00:00");
  assert.strictEqual(r.body.advice.routines.length, 3);
});

test("/api/air returns 404 with a helpful message for an unknown place", async () => {
  const realFetch = global.fetch;
  const localFetch = (u, o) => realFetch(u, o);
  const restore = mockFetch();
  const mocked = global.fetch;
  global.fetch = (u, o) => (String(u).startsWith("http://127.0.0.1") ? localFetch(u, o) : mocked(u, o));
  const r = await call("/api/air?city=nowhere");
  global.fetch = realFetch; restore();
  assert.strictEqual(r.status, 404);
  assert.match(r.body.error, /Couldn't find/);
});

test("invalid profile falls back to general instead of reaching the model", async () => {
  const realFetch = global.fetch;
  const localFetch = (u, o) => realFetch(u, o);
  const restore = mockFetch();
  const mocked = global.fetch;
  global.fetch = (u, o) => (String(u).startsWith("http://127.0.0.1") ? localFetch(u, o) : mocked(u, o));
  const r = await call("/api/air?city=Hyderabad&profile=%3Cscript%3E");
  global.fetch = realFetch; restore();
  assert.strictEqual(r.body.profile, "general");
});
