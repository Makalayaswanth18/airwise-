# Airwise: Urban Air Quality Assistant

Live air quality for any city, turned into advice you can act on: health risk for the person you are protecting, three low-emission daily routines, three indoor air hacks, and the cleanest hour to go outside.

**Live app:** https://airwise-1wzv.onrender.com

## Problem

Millions of city residents see an AQI number but do not know what to do about it. Airwise converts live data into specific, personalised guidance for children, older adults, people with asthma, athletes and pregnant users.

## How it works

```mermaid
flowchart LR
  U[Browser] -->|city + profile| A[Express API]
  A --> G[Open-Meteo geocoding]
  A --> Q[Open-Meteo air quality + 24h forecast]
  A -->|AQI, pollutants, profile| M[Gemini API]
  M -->|structured JSON advice| A
  A -.->|AI unavailable| F[Rule-based fallback]
  A --> U
```

1. The browser sends a city and a health profile to `GET /api/air`.
2. The server geocodes the place and fetches current conditions plus a 24 h forecast.
3. Gemini receives the AQI, pollutants, profile and best hour, and returns strict JSON advice.
4. If Gemini is unavailable the app answers with deterministic rule-based advice and labels it as such in the UI. It never presents fallback text as AI output.

## Project structure

| Path | Responsibility |
| --- | --- |
| `server.js` | Process entry point |
| `src/app.js` | Express app factory, routes, security headers, error handling |
| `src/aqi.js` | AQI categories, geocoding, air-quality fetch, best-hour logic |
| `src/gemini.js` | Gemini client: model discovery, retry, response validation |
| `src/fallback.js` | Rule-based advice used when the AI is unavailable |
| `src/cache.js`, `src/rate-limit.js` | TTL cache with size cap; sliding-window rate limiter |
| `src/config.js`, `src/errors.js` | Constants; HTTP error type |
| `public/` | Accessible UI: `index.html`, `styles.css`, `app.js` |
| `test/` | Unit and integration tests (47) |

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/air?city=Hyderabad&profile=asthma` | AQI, band, 24 h forecast, best hour, advice (`source: "gemini"` or `"rules"`) |
| `GET /api/status` | Diagnostics: key present, models available, live status per model (never returns the key) |
| `GET /healthz` | Liveness probe |

Profiles: `general`, `child`, `elderly`, `asthma`, `athlete`, `pregnant`. Unknown values are coerced to `general`.

## Quality, security and accessibility

- **Tests:** `npm test` runs 47 tests with all network calls mocked. `npm run test:coverage` reports about 96% line coverage.
- **Lint:** ESLint flat config (`npm run lint`), `.editorconfig` for consistent formatting.
- **Security:** API key stays server-side (environment variable or secret manager). Input is length-limited and profile is allow-listed. All model output is validated and HTML-escaped before display. Content-Security-Policy, `X-Frame-Options`, `nosniff`, `Referrer-Policy` and `Permissions-Policy` headers. Per-client rate limiting (trust-proxy aware). Container runs as a non-root user.
- **Efficiency:** 10-minute response cache with an entry cap; degraded answers are never cached. Gemini models are discovered once and cached. Upstream calls have timeouts.
- **Accessibility:** labelled form controls, skip link, `role="meter"` AQI scale with text value, live region for results with `aria-busy`, hourly values available as a table, colour is never the only signal, reduced-motion support.
- **Resilience:** model discovery via ListModels, one retry on 429/503, automatic fallback to the next model, then to rule-based advice.

## Run locally

```bash
npm install
GEMINI_API_KEY=your_key npm start   # http://localhost:8080
npm test
npm run lint
```

Without a key the app still works and shows clearly labelled rule-based advice.

## Deploy

Docker (works on Cloud Run, Render, Fly, etc.):

```bash
docker build -t airwise .
docker run -p 8080:8080 -e GEMINI_API_KEY=your_key airwise
```

Cloud Run:

```bash
echo -n "YOUR_KEY" | gcloud secrets create gemini-api-key --data-file=-
gcloud run deploy airwise --source . --region asia-south1 --allow-unauthenticated \
  --set-secrets GEMINI_API_KEY=gemini-api-key:latest
```

## Google tools used

Gemini API (advice generation), Open-Meteo (data), Docker/Cloud Run-compatible deployment.

## License

MIT
