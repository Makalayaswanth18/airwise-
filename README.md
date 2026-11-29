# Airwise: Urban Air Quality Assistant

Live air quality for any city, turned into advice you can act on: health risk for the person you are protecting, three low-emission daily routines, three indoor air hacks, and the cleanest hour to go outside.

**Live app:** https://airwise-1wzv.onrender.com

## Chosen vertical

**Urban Air Quality Assistant** for city residents, with the user's health profile as the persona that drives the logic:

| Persona | Why it matters |
| --- | --- |
| General adult | Baseline guidance |
| Child | Breathes faster, more exposed per kilo of body weight |
| Older adult | Higher cardiovascular and respiratory risk |
| Asthma / breathing issues | Needs earlier, stricter precautions |
| Runner / outdoor athlete | High exertion outdoors; timing matters most |
| Pregnant | Advised to limit exposure and use a well-fitted mask on bad days |

## Problem

Millions of city residents see an AQI number but do not know what to do about it. Airwise converts live data into specific, personalised guidance.

## Approach and logic

1. **Ground truth first.** All numbers (AQI, PM2.5, PM10, NO₂, O₃, 24 h forecast) come from Open-Meteo. The AI never invents measurements; it only explains them.
2. **Context-aware advice.** Gemini receives the AQI category, pollutant levels, the cleanest hour and the selected persona, and must reply with strict JSON (summary, health risk, 3 routines, 3 indoor tips, best-time note). Replies are validated and trimmed before use.
3. **Decisions from context.** The UI colour, summary wording and precautions change with the six official US AQI bands and with the persona.
4. **Never fail silently, never mislead.** If the AI is slow, overloaded or returns something invalid, the app falls back to deterministic rule-based advice and labels it "Rule-based advice" in the UI. AI output is always labelled "AI-generated advice (Gemini)".
5. **Resilient model use.** The server asks Google which models the API key can use, tries them in preference order, retries once on 429/503, and only then falls back.

## How the solution works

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
2. `parseAirQuery` validates and normalises the input; unknown profiles become `general`.
3. `buildAirReport` geocodes the place, fetches current conditions plus the forecast, picks the cleanest hour and asks Gemini for advice (or builds the fallback).
4. Only AI answers are cached (10 minutes), so a recovered AI is used on the next request.
5. The browser renders the response with DOM calls (no HTML strings), so API data is always displayed as text.

## Assumptions made

- AQI uses the **US AQI** scale because it is the scale Open-Meteo provides worldwide.
- The first geocoding match is the place the user meant; ambiguous names resolve to the most prominent result and the resolved place is always shown.
- Advice is general guidance for the selected persona, **not medical advice**; users with conditions should follow their doctor's guidance.
- Forecast values are model estimates from Open-Meteo and may differ from local sensors.
- The "best hour" is the lowest forecast AQI in the next 24 hours, regardless of daylight or the user's schedule.
- The deployment runs on a free instance, so the first request after idle time can take up to ~50 seconds.

## Limitations

No user accounts or saved locations, no address-level or sensor-level data, and English only. These are deliberate scope choices for the challenge.

## Project structure

| Path | Responsibility |
| --- | --- |
| `server.js` | Process entry point |
| `src/app.js` | Express app factory: routes, security headers, error handling |
| `src/air-report.js` | Query validation and the air-report use case |
| `src/aqi.js` | AQI categories, geocoding, air-quality fetch, best-hour logic |
| `src/gemini.js` | Gemini client: model discovery, retry, response validation |
| `src/fallback.js` | Rule-based advice used when the AI is unavailable |
| `src/cache.js`, `src/rate-limit.js` | TTL cache with size cap; sliding-window rate limiter |
| `src/config.js`, `src/errors.js` | Constants; HTTP error type |
| `public/render.js` | Pure DOM rendering (testable, no innerHTML) |
| `public/app.js`, `index.html`, `styles.css` | Page controller and accessible UI |
| `test/` | 55 unit and integration tests |

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/air?city=Hyderabad&profile=asthma` | AQI, band, 24 h forecast, best hour, advice (`source: "gemini"` or `"rules"`) |
| `GET /api/status` | Diagnostics: key present, models available, live status per model (never returns the key) |
| `GET /healthz` | Liveness probe |

Profiles: `general`, `child`, `elderly`, `asthma`, `athlete`, `pregnant`.

## Quality, security and accessibility

- **Tests:** `npm test` runs 55 tests with every network call mocked, including DOM tests of the UI. `npm run test:coverage` reports about 99% line coverage.
- **Lint:** ESLint flat config (`npm run lint`) and `.editorconfig`.
- **Security:** API key stays server-side. Input is length-limited and the profile is allow-listed. Model output is validated, then rendered as text. Content-Security-Policy, `X-Frame-Options`, `nosniff`, `Referrer-Policy` and `Permissions-Policy` headers. Per-client rate limiting that respects the proxy. Container runs as a non-root user.
- **Efficiency:** capped response cache, cached model discovery, timeouts on every upstream call, no unnecessary dependencies at runtime.
- **Accessibility:** labelled controls, skip link, `role="meter"` AQI scale with a text value, live region with `aria-busy` and focus management, hourly values available as a table, colour is never the only signal, reduced-motion support.

## Run locally

```bash
npm install
GEMINI_API_KEY=your_key npm start   # http://localhost:8080
npm test
npm run lint
```

Without a key the app still works and shows clearly labelled rule-based advice.

## Deploy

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

Gemini API (advice generation), Open-Meteo (data), Docker / Cloud Run compatible deployment.

## License

MIT
