"use strict";

const SUMMARY = {
  good: "Air is clean. Normal outdoor activity is fine.",
  moderate: "Air is acceptable, but unusually sensitive people should take care.",
  sensitive: "Sensitive groups should limit long or heavy outdoor activity.",
  unhealthy: "Air is polluted right now. Limit time outdoors.",
  veryunhealthy: "Air is very polluted. Avoid outdoor activity.",
  hazardous: "Hazardous air. Stay indoors with windows closed.",
};

const PROFILE_NOTE = {
  general: "",
  child: " Children breathe faster and are more affected, so keep play indoors on bad days.",
  elderly: " Older adults should avoid outdoor exertion and keep medication handy.",
  asthma: " With asthma, keep your inhaler with you and avoid outdoor exercise when AQI is above 100.",
  athlete: " Move hard workouts indoors or to the cleanest hour; avoid running near traffic.",
  pregnant: " Limit outdoor time on bad days and wear a well-fitted N95 mask if you must go out.",
};

const HIGH_RISK_BANDS = ["unhealthy", "veryunhealthy", "hazardous"];

/**
 * Deterministic advice used whenever the AI service is unavailable.
 * @param {{key: string}} aqiBand
 * @param {string} [profile]
 */
function fallback(aqiBand, profile = "general") {
  const high = HIGH_RISK_BANDS.includes(aqiBand.key);
  const baseRisk = high
    ? "Everyone may feel irritation; sensitive groups face real risk."
    : "Low risk for most people; sensitive groups may notice symptoms.";
  return {
    summary: SUMMARY[aqiBand.key] || "Check the AQI and take care.",
    health_risk: baseRisk + (PROFILE_NOTE[profile] || ""),
    routines: [
      "Switch one short trip to walking, cycling or the metro.",
      "Carpool or combine errands into one trip.",
      "Avoid idling your engine; switch it off at signals over 30 seconds.",
    ],
    indoor_hacks: [
      "Keep windows closed during the worst hours; ventilate when AQI is lowest.",
      "Run a HEPA purifier or a DIY box-fan filter in the room you sleep in.",
      "Damp-mop instead of sweeping, and use the kitchen chimney while cooking.",
    ],
    best_time_note: "Plan outdoor activity in the lowest-AQI hours shown in the chart.",
    source: "rules",
  };
}

module.exports = { fallback };
