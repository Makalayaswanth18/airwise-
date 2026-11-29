"use strict";
const config = require("./config");
const { band, geocode, fetchAirQuality, bestHour } = require("./aqi");
const { fallback } = require("./fallback");
const { HttpError } = require("./errors");

/**
 * @typedef {object} AirQuery
 * @property {string} city Trimmed place name, never empty
 * @property {string} profile One of config.PROFILES
 */

/**
 * @typedef {object} AirReport
 * @property {string} place Human-readable resolved place
 * @property {number} aqi Current US AQI
 * @property {{key: string, label: string}} band AQI category
 * @property {{pm2_5: number, pm10: number, no2: number, o3: number}} pollutants µg/m³
 * @property {{time: string, aqi: number}[]} hours Next 24 hourly AQI values
 * @property {string} bestHour Cleanest hour as "HH:MM"
 * @property {string} profile Health profile the advice is written for
 * @property {object} advice Advice with `source` of "gemini" or "rules"
 */

/**
 * Validate and normalise the query string of /api/air.
 * @param {Record<string, unknown>} query
 * @returns {AirQuery}
 * @throws {HttpError} 400 when the city is blank
 */
function parseAirQuery(query) {
  const city = String(query.city || config.DEFAULT_CITY).trim().slice(0, config.MAX_CITY_LENGTH);
  if (!city) throw new HttpError(400, "Enter a city or area name.");
  const profile = config.PROFILES.includes(query.profile) ? query.profile : "general";
  return { city, profile };
}

/**
 * Combine live air data with AI advice (or the labelled rule-based fallback).
 * @param {AirQuery} query
 * @param {{advise: Function}} gemini Gemini client
 * @returns {Promise<{payload: AirReport, aiAnswered: boolean, reason?: string}>}
 */
async function buildAirReport({ city, profile }, gemini) {
  const location = await geocode(city);
  const air = await fetchAirQuality(location);
  const aqiBand = band(air.aqi);
  const best = bestHour(air.hours);

  const result = await gemini.advise({
    place: location.place, aqi: air.aqi, band: aqiBand,
    pollutants: air.pollutants, profile, bestHour: best.label,
  });
  const advice = result.ok
    ? { ...result.advice, source: "gemini" }
    : { ...fallback(aqiBand, profile), reason: result.reason };

  return {
    aiAnswered: result.ok,
    reason: result.reason,
    payload: {
      place: location.place, aqi: air.aqi, band: aqiBand, pollutants: air.pollutants,
      hours: air.hours, bestHour: best.label, profile, advice,
    },
  };
}

module.exports = { parseAirQuery, buildAirReport };
