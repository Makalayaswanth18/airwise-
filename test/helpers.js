"use strict";

const LOCAL = "http://127.0.0.1";

/** Build a minimal fetch Response stand-in. */
const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** Replace global fetch for outbound calls while letting requests to the local test server through. */
function mockFetch(handler) {
  const real = global.fetch;
  global.fetch = async (url, options) => {
    const target = String(url);
    return target.startsWith(LOCAL) ? real(url, options) : handler(target, options);
  };
  return () => { global.fetch = real; };
}

/** Run `fn(baseUrl)` against a temporary server for `app`. */
async function withServer(app, fn) {
  const server = app.listen(0);
  try {
    return await fn(`${LOCAL}:${server.address().port}`);
  } finally {
    server.close();
  }
}

const HYDERABAD = { name: "Hyderabad", admin1: "Telangana", country: "India", latitude: 17.4, longitude: 78.4 };

/** Open-Meteo payload: 48 hourly values that rise through the day, so hour 0 is the cleanest. */
function airPayload(currentAqi = 160) {
  const times = Array.from({ length: 48 }, (_, i) => `2026-11-26T${String(i % 24).padStart(2, "0")}:00`);
  return {
    current: { time: times[0], us_aqi: currentAqi, pm2_5: 70, pm10: 90, nitrogen_dioxide: 20, ozone: 30 },
    hourly: { time: times, us_aqi: times.map((_, i) => 100 + (i % 24) * 5) },
  };
}

const GOOD_ADVICE = {
  summary: "Moderate air today.",
  health_risk: "Mild irritation possible.",
  routines: ["a", "b", "c", "d"],
  indoor_hacks: ["x", "y", "z"],
  best_time_note: "Go out at 07:00.",
};

/** Route handler covering geocoding and air quality; extend via `extra`. */
function upstream({ aqi = 160, geocodeHit = HYDERABAD, extra } = {}) {
  const calls = [];
  const handler = (url, options) => {
    calls.push(url);
    if (extra) {
      const hit = extra(url, options);
      if (hit) return hit;
    }
    if (url.includes("geocoding")) return jsonResponse(geocodeHit ? { results: [geocodeHit] } : {});
    if (url.includes("air-quality")) return jsonResponse(airPayload(aqi));
    throw new Error(`unexpected url ${url}`);
  };
  return { handler, calls };
}

const silentLogger = { error() {} };

module.exports = { jsonResponse, mockFetch, withServer, airPayload, upstream, GOOD_ADVICE, silentLogger, HYDERABAD };
