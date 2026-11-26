# Airwise: Urban Air Quality Assistant

**Problem:** Millions of city residents see an AQI number but don't know what to do about it.
**Solution:** Airwise turns live AQI into personalised, actionable guidance: health risk for who you're protecting, 3 low-emission routines, 3 indoor air hacks, and the cleanest hour to go outside in the next 24h.

## How it works
1. User enters a city/area and who is affected (child, older adult, asthma, athlete, pregnant, general).
2. Backend geocodes the place and pulls live + 24h forecast air quality from Open-Meteo (no API key needed).
3. Gemini (`gemini-2.5-flash`, JSON mode) generates tailored advice. A rule-based fallback keeps the app working if the model call fails.
4. UI shows the AQI, a colour-coded scale (the page tint changes with the AQI band), advice, and a 24h chart with the best hour highlighted.

## Google Cloud tools
Cloud Run (hosting), Secret Manager (Gemini API key), Gemini API via Google AI Studio.

## Security and stability
- API key stays server-side, injected from Secret Manager; never sent to the browser.
- Input validation (length cap, profile allow-list), HTML-escaped output, per-IP rate limit.
- 10-minute response cache (efficiency), timeouts on all upstream calls, graceful errors, Gemini fallback, `/healthz` endpoint.

## Tests
```bash
npm test   # node:test, no extra deps; upstream APIs are mocked
```

## Run locally
```bash
npm install
GEMINI_API_KEY=your_key npm start   # http://localhost:8080
```

## Deploy to Cloud Run
```bash
echo -n "YOUR_GEMINI_KEY" | gcloud secrets create gemini-api-key --data-file=-
gcloud run deploy airwise --source . --region asia-south1 --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest
```
(Grant the Cloud Run service account `Secret Manager Secret Accessor` on the secret.)
Then add the verification tag the challenge requires to the service.
