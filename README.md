# Atmosphere

Worldwide weather dashboard — React 19 + TypeScript (strict) + Tailwind CSS v4, powered by the free
[Open-Meteo](https://open-meteo.com/) Geocoding and Forecast APIs (no API key, `timezone=auto`).

## Scripts
| Command | What it does |
| --- | --- |
| `npm install` | Install dependencies |
| `npm run dev` | Dev server with unminified build, source maps, rebuild-on-save and live reload (`PORT` / `--port`, default 5173) |
| `npm run build` | Production build → `dist/` (`index.html` + `app.js` + `app.css`, plus a self-contained `atmosphere.html`) |
| `npm run preview` | Serve `dist/` locally (default `http://127.0.0.1:4173`, `--host 0.0.0.0` to share on your network) |
| `npm run typecheck` | `tsc --noEmit` with strict flags (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`, …) |
| `npm run check` | typecheck + build |
| `npm run test:e2e` | Headless-Chromium end-to-end suite (needs `npm run build` first; see below) |
| `npm run test:unit` | 41 fast unit tests (unit conversions, time zones, WMO mapping, guards, response normalisation) |
| `npm test` | unit + end-to-end |
| `npm run clean` | Remove `dist/` |

Browser geolocation needs a secure context: `localhost` and `https://` work, plain `http://<LAN-IP>` does not.

## End-to-end tests
`tests/e2e.mjs` serves the built app and intercepts **only** requests to `*.open-meteo.com`, answering with fixtures
shaped like the real API so failures, empty results, sparse data, slow/out-of-order responses and GPS can be tested
deterministically. It covers search (stale results, keyboard, ARIA), coordinate precision + caching, units, missing data,
API failures, GPS + time zone, favorites, compare, corrupt localStorage, 7 viewport widths and console health.
Set `SHOTS=./shots` to save screenshots. Requires Playwright's Chromium (`npx playwright install chromium`).

## Structure
- `src/api/openMeteo.ts` – geocoding + forecast services: 4-dp coordinate rounding, TTL/size-bounded promise cache,
  request timeout, typed errors, defensive normalisation of sparse responses
- `src/hooks/` – `useForecast`, `useDebounce`, `useLocalStorage` (validated), `useClock`
- `src/utils/` – formatting/unit conversion (data stays °C / km/h / mm / m and is converted only for display),
  WMO code mapping, localStorage guards
- `src/components/` – search combobox, current weather, hourly, 7-day, details grid, compare, favorites, sidebar,
  skeletons, error boundary, SVG weather icons
