const express = require("express");
const path = require("path");
const app = express();
app.use(express.json({ limit: "10kb" }));
app.use(express.static(path.join(__dirname, "public")));

const GEMINI_KEY = process.env.GEMINI_API_KEY;
const MODELS = [process.env.GEMINI_MODEL, "gemini-2.5-flash", "gemini-flash-latest", "gemini-2.0-flash"].filter(Boolean);
const PROFILES = ["general", "child", "elderly", "asthma", "athlete", "pregnant"];

// Simple in-memory rate limit: 20 requests / minute / IP
const hits = new Map();
app.use("/api", (req, res, next) => {
  const ip = req.ip, now = Date.now();
  const arr = (hits.get(ip) || []).filter(t => now - t < 60000);
  if (arr.length >= 20) return res.status(429).json({ error: "Too many requests. Wait a minute and try again." });
  arr.push(now); hits.set(ip, arr); next();
});

function band(aqi) {
  if (aqi <= 50) return { key: "good", label: "Good" };
  if (aqi <= 100) return { key: "moderate", label: "Moderate" };
  if (aqi <= 150) return { key: "sensitive", label: "Unhealthy for sensitive groups" };
  if (aqi <= 200) return { key: "unhealthy", label: "Unhealthy" };
  if (aqi <= 300) return { key: "veryunhealthy", label: "Very unhealthy" };
  return { key: "hazardous", label: "Hazardous" };
}

// Rule-based fallback so the app still answers if Gemini is down or rate-limited
const PROFILE_NOTE = {general:"",child:" Children breathe faster and are more affected, so keep play indoors on bad days.",elderly:" Older adults should avoid outdoor exertion and keep medication handy.",asthma:" With asthma, keep your inhaler with you and avoid outdoor exercise when AQI is above 100.",athlete:" Move hard workouts indoors or to the cleanest hour; avoid running near traffic.",pregnant:" Limit outdoor time on bad days and wear a well-fitted N95 mask if you must go out."};

const SUMMARY = {
  good: "Air is clean. Normal outdoor activity is fine.",
  moderate: "Air is acceptable, but unusually sensitive people should take care.",
  sensitive: "Sensitive groups should limit long or heavy outdoor activity.",
  unhealthy: "Air is polluted right now. Limit time outdoors.",
  veryunhealthy: "Air is very polluted. Avoid outdoor activity.",
  hazardous: "Hazardous air. Stay indoors with windows closed."
};

function fallback(b, profile = "general") {
  const high = ["unhealthy", "veryunhealthy", "hazardous"].includes(b.key);
  return {
    summary: SUMMARY[b.key] || "Check the AQI and take care.",
    health_risk: (high ? "Everyone may feel irritation; sensitive groups face real risk." : "Low risk for most people; sensitive groups may notice symptoms.") + (PROFILE_NOTE[profile] || ""),
    routines: ["Switch one short trip to walking, cycling or the metro.", "Carpool or combine errands into one trip.", "Avoid idling your engine; switch it off at signals over 30 seconds."],
    indoor_hacks: ["Keep windows closed during the worst hours; ventilate when AQI is lowest.", "Run a HEPA purifier or a DIY box-fan filter in the room you sleep in.", "Damp-mop instead of sweeping, and use the kitchen chimney while cooking."],
    best_time_note: "Plan outdoor activity in the lowest-AQI hours shown in the chart.",
    source: "rules"
  };
}

function pickModels(list) {
  return list
    .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
    .map(m => String(m.name).replace("models/", ""))
    .filter(n => /flash/.test(n) && !/image|tts|audio|live|robotics|computer|embedding|native|thinking|exp/.test(n))
    .sort((x, y) => {
      const kx = (/latest/.test(x) ? 0 : 1) * 2 + (/lite/.test(x) ? 1 : 0);
      const ky = (/latest/.test(y) ? 0 : 1) * 2 + (/lite/.test(y) ? 1 : 0);
      return kx - ky || y.localeCompare(x);
    })
    .slice(0, 5);
}

let modelCache = { t: 0, list: [] };
async function getModels() {
  if (modelCache.list.length && Date.now() - modelCache.t < 10 * 60 * 1000) return modelCache.list;
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      headers: { "x-goog-api-key": GEMINI_KEY }, signal: AbortSignal.timeout(8000)
    });
    if (r.ok) {
      const picked = pickModels((await r.json()).models || []);
      if (picked.length) { modelCache = { t: Date.now(), list: picked }; return picked; }
    }
  } catch (e) { /* fall through to static list */ }
  return MODELS;
}

async function askGemini({ place, aqi, b, pollutants, profile, bestHour }) {
  if (!GEMINI_KEY) return { ...fallback(b, profile), reason: "no_api_key_set" };
  const prompt = `You are an urban air quality advisor for Indian cities. Be specific, practical and brief. No medical diagnosis.
Location: ${place}. Current US AQI: ${aqi} (${b.label}). Pollutants (ug/m3): ${JSON.stringify(pollutants)}.
Person affected: ${profile}. Lowest-AQI hour today: ${bestHour}.
Return JSON only with keys: summary (1 sentence), health_risk (1-2 sentences tailored to the person affected), routines (array of exactly 3 low-emission daily routine suggestions for city life, each under 22 words), indoor_hacks (array of exactly 3 indoor air tips, each under 22 words), best_time_note (1 sentence on when to go outside).`;
  const reasons = [];
  for (const model of await getModels()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const cfg = { responseMimeType: "application/json", temperature: 0.4 };
        if (model.startsWith("gemini-2.5")) cfg.thinkingConfig = { thinkingBudget: 0 };
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: cfg }),
          signal: AbortSignal.timeout(12000)
        });
        if (r.status === 503 || r.status === 429) {
          reasons.push(model + ":" + r.status);
          await new Promise(res => setTimeout(res, 800));
          continue;
        }
        if (!r.ok) { reasons.push(model + ":" + r.status); break; }
        const j = await r.json();
        const out = JSON.parse(j.candidates[0].content.parts[0].text);
        if (!Array.isArray(out.routines) || !Array.isArray(out.indoor_hacks)) throw new Error("bad_shape");
        return { ...out, source: "gemini" };
      } catch (e) {
        reasons.push(model + ":" + (e.name || "error"));
        break;
      }
    }
  }
  console.error("Gemini failed:", reasons.join(", "));
  return { ...fallback(b, profile), reason: reasons.join(", ") };
}

const cache = new Map(); // key -> {t, data}; 10 min TTL keeps Gemini + API calls low
const TTL = 10 * 60 * 1000;

app.get("/api/air", async (req, res) => {
  const city = String(req.query.city || "Hyderabad").trim().slice(0, 80);
  const profile = PROFILES.includes(req.query.profile) ? req.query.profile : "general";
  if (!city) return res.status(400).json({ error: "Enter a city or area name." });
  const ckey = city.toLowerCase() + "|" + profile;
  const hit = cache.get(ckey);
  if (hit && Date.now() - hit.t < TTL) return res.json(hit.data);
  try {
    const g = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1`, { signal: AbortSignal.timeout(10000) })).json();
    if (!g.results || !g.results.length) return res.status(404).json({ error: `Couldn't find "${city}". Try a nearby city name.` });
    const p = g.results[0];
    const place = [p.name, p.admin1, p.country].filter(Boolean).join(", ");
    const a = await (await fetch(`https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${p.latitude}&longitude=${p.longitude}&current=us_aqi,pm2_5,pm10,nitrogen_dioxide,ozone&hourly=us_aqi&forecast_days=2&timezone=auto`, { signal: AbortSignal.timeout(10000) })).json();
    if (!a.current || a.current.us_aqi == null) return res.status(502).json({ error: "No air quality data for this location yet. Try a larger nearby city." });
    const aqi = Math.round(a.current.us_aqi);
    const b = band(aqi);
    const pollutants = { pm2_5: a.current.pm2_5, pm10: a.current.pm10, no2: a.current.nitrogen_dioxide, o3: a.current.ozone };
    // next 24 hours from now
    const idx = a.hourly.time.findIndex(t => t >= a.current.time);
    const start = idx < 0 ? 0 : idx;
    const hours = a.hourly.time.slice(start, start + 24).map((t, i) => ({ time: t, aqi: Math.round(a.hourly.us_aqi[start + i] ?? 0) }));
    const best = hours.reduce((m, h) => (h.aqi < m.aqi ? h : m), hours[0]);
    const bestHour = best.time.slice(11, 16);
    const advice = await askGemini({ place, aqi, b, pollutants, profile, bestHour });
    const data = { place, aqi, band: b, pollutants, hours, bestHour, profile, advice };
    if (advice.source === "gemini") cache.set(ckey, { t: Date.now(), data });
    res.json(data);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Couldn't fetch air data. Check your connection and try again." });
  }
});

app.get("/api/status", async (req, res) => {
  const out = { keyPresent: !!GEMINI_KEY, models: [] };
  if (GEMINI_KEY) {
    const names = await getModels();
    out.available = names;
    for (const model of names.slice(0, 3)) {
      try {
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
          body: JSON.stringify({ contents: [{ parts: [{ text: "Reply with the word OK" }] }] }),
          signal: AbortSignal.timeout(8000)
        });
        out.models.push({ model, status: r.status });
      } catch (e) { out.models.push({ model, status: e.name || "error" }); }
    }
  }
  res.json(out);
});

app.get("/healthz", (_, res) => res.send("ok"));
if (require.main === module) app.listen(process.env.PORT || 8080, () => console.log("Airwise running"));
module.exports = { app, band, fallback, pickModels };
