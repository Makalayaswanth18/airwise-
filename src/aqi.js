"use strict";
const { HttpError } = require("./errors");
const { UPSTREAM_TIMEOUT_MS, FORECAST_HOURS } = require("./config");

const GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search";
const AIR_QUALITY_URL = "https://air-quality-api.open-meteo.com/v1/air-quality";

/** US AQI categories, ordered by upper bound. */
const BANDS = [
  { max: 50, key: "good", label: "Good" },
  { max: 100, key: "moderate", label: "Moderate" },
  { max: 150, key: "sensitive", label: "Unhealthy for sensitive groups" },
  { max: 200, key: "unhealthy", label: "Unhealthy" },
  { max: 300, key: "veryunhealthy", label: "Very unhealthy" },
  { max: Infinity, key: "hazardous", label: "Hazardous" },
];

/**
 * Map a US AQI value to its category.
 * @param {number} aqi
 * @returns {{key: string, label: string}}
 */
function band(aqi) {
  const { key, label } = BANDS.find((b) => aqi <= b.max);
  return { key, label };
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  if (!res.ok) throw new HttpError(502, "The air quality provider is unavailable. Try again shortly.");
  return res.json();
}

/**
 * Resolve a place name to coordinates.
 * @param {string} city
 * @returns {Promise<{latitude: number, longitude: number, place: string}>}
 * @throws {HttpError} 404 when nothing matches
 */
async function geocode(city) {
  const data = await getJson(`${GEOCODE_URL}?name=${encodeURIComponent(city)}&count=1`);
  const hit = data.results && data.results[0];
  if (!hit) throw new HttpError(404, `Couldn't find "${city}". Try a nearby city name.`);
  const place = [hit.name, hit.admin1, hit.country].filter(Boolean).join(", ");
  return { latitude: hit.latitude, longitude: hit.longitude, place };
}

/**
 * Hourly AQI values starting from the current hour.
 * @param {object} data Open-Meteo response
 * @param {number} [count]
 * @returns {{time: string, aqi: number}[]}
 */
function nextHours(data, count = FORECAST_HOURS) {
  const start = Math.max(data.hourly.time.findIndex((t) => t >= data.current.time), 0);
  return data.hourly.time.slice(start, start + count).map((time, i) => ({
    time,
    aqi: Math.round(data.hourly.us_aqi[start + i] ?? 0),
  }));
}

/**
 * Fetch current conditions and a 24 h AQI forecast.
 * @param {{latitude: number, longitude: number}} coords
 * @throws {HttpError} 502 when the provider has no data for the location
 */
async function fetchAirQuality({ latitude, longitude }) {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current: "us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone",
    hourly: "us_aqi",
    forecast_days: "2",
    timezone: "auto",
  });
  const data = await getJson(`${AIR_QUALITY_URL}?${params}`);
  if (!data.current || data.current.us_aqi === null || data.current.us_aqi === undefined) {
    throw new HttpError(502, "No air quality data for this location yet. Try a larger nearby city.");
  }
  const { current } = data;
  return {
    aqi: Math.round(current.us_aqi),
    pollutants: { pm2_5: current.pm2_5, pm10: current.pm10, no2: current.nitrogen_dioxide, o3: current.ozone },
    hours: nextHours(data),
  };
}

/**
 * Cleanest hour in a forecast.
 * @param {{time: string, aqi: number}[]} hours
 * @returns {{label: string, aqi: number|null}} label is "HH:MM", or "n/a" for an empty forecast
 */
function bestHour(hours) {
  if (!hours.length) return { label: "n/a", aqi: null };
  const best = hours.reduce((min, h) => (h.aqi < min.aqi ? h : min), hours[0]);
  return { label: best.time.slice(11, 16), aqi: best.aqi };
}

module.exports = { band, geocode, fetchAirQuality, nextHours, bestHour };
