import { parseQuery } from '../utils/query';
import type { Forecast, ForecastApiResponse, GeoApiResult, Location } from '../types';

const GEO_URL = 'https://geocoding-api.open-meteo.com/v1/search';
const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';

/** How long a forecast / search result is considered fresh. */
export const FORECAST_TTL = 10 * 60 * 1000;
const SEARCH_TTL = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;
const REQUEST_TIMEOUT_MS = 15_000;
/** Forced refreshes of the same place within this window share one request (double-clicks, duplicate cards). */
const FORCE_COALESCE_MS = 800;
/** 4 decimal places ≈ 11 m. Used for both the request and the cache key so they always agree. */
const COORD_DECIMALS = 4;

export class ApiError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ApiError';
  }
}

// ---------- helpers ----------
export function roundCoord(n: number): number {
  const f = 10 ** COORD_DECIMALS;
  return Math.round(n * f) / f;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const at = <T>(arr: readonly (T | null)[] | undefined, i: number): T | null => arr?.[i] ?? null;

/** Collapse whitespace so "  new   york " and "new york" are one query / one cache entry. */
export const normaliseQuery = (q: string) => q.trim().replace(/\s+/g, ' ');

function validateCoords(lat: number, lon: number): void {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    throw new ApiError('That location has invalid coordinates, so its weather can’t be loaded.');
  }
}

/** Small TTL + size-bounded promise cache. Stores in-flight promises so identical calls are shared. */
class TtlCache<V> {
  private readonly map = new Map<string, { at: number; value: Promise<V> }>();
  constructor(
    private readonly ttl: number,
    private readonly max: number,
  ) {}

  get(key: string): Promise<V> | undefined {
    const hit = this.map.get(key);
    if (!hit) return undefined;
    if (Date.now() - hit.at >= this.ttl) {
      this.map.delete(key);
      return undefined;
    }
    return hit.value;
  }

  /** Milliseconds since `key` was stored, or undefined if absent/expired. */
  age(key: string): number | undefined {
    const hit = this.map.get(key);
    return hit ? Date.now() - hit.at : undefined;
  }

  set(key: string, value: Promise<V>): void {
    this.map.delete(key); // re-insert so Map order == recency order
    this.map.set(key, { at: Date.now(), value });
    while (this.map.size > this.max) {
      const oldest = this.map.keys().next();
      if (oldest.done) break;
      this.map.delete(oldest.value);
    }
  }

  /** Remove `key` only if it still holds `value` – a late failure must not evict a newer, good entry. */
  deleteIfCurrent(key: string, value: Promise<V>): void {
    if (this.map.get(key)?.value === value) this.map.delete(key);
  }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
// The three HTTP-date formats (RFC 9110 §5.6.7); all are GMT. Weekday names are accepted but not validated.
//   IMF-fixdate: Thu, 26 Nov 2026 12:01:30 GMT      RFC 850: Thursday, 26-Nov-26 12:01:30 GMT      asctime: Thu Nov 26 12:01:30 2026
const IMF = /^[A-Za-z]{3}, (\d{2}) ([A-Za-z]{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2}) GMT$/;
const RFC850 = /^[A-Za-z]{6,9}, (\d{2})-([A-Za-z]{3})-(\d{2}) (\d{2}):(\d{2}):(\d{2}) GMT$/;
const ASCTIME = /^[A-Za-z]{3} ([A-Za-z]{3}) ([ \d]\d) (\d{2}):(\d{2}):(\d{2}) (\d{4})$/;

/** Milliseconds since the epoch for an HTTP-date (always read as GMT, never the user's local zone), or null. */
/**
 * RFC 9110 §5.6.7: a two-digit year that would be MORE than 50 years in the future is the most recent
 * past year with the same last two digits. (A fixed 70-cut-off is wrong: it changes meaning every year.)
 */
function fullYear(yy2: number, month: number, d: number, hh: number, mm: number, ss: number, now: number): number {
  const century = Math.floor(new Date(now).getUTCFullYear() / 100) * 100;
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + 50);
  // Latest candidate year (this, previous or next century) that is not more than 50 years ahead.
  for (const c of [century + 100, century, century - 100]) if (Date.UTC(c + yy2, month, d, hh, mm, ss) <= limit.getTime()) return c + yy2;
  return century - 100 + yy2;
}

function parseHttpDate(v: string, now: number): number | null {
  // Normalise every format to [day, month-name, year, hh, mm, ss].
  let f: string[] | null = null;
  const imf = IMF.exec(v);
  const rfc = RFC850.exec(v);
  const asc = ASCTIME.exec(v);
  if (imf) f = imf.slice(1);
  else if (rfc) {
    f = [rfc[1] ?? '', rfc[2] ?? '', rfc[3] ?? '', rfc[4] ?? '', rfc[5] ?? '', rfc[6] ?? ''];
  } else if (asc) f = [asc[2] ?? '', asc[1] ?? '', asc[6] ?? '', asc[3] ?? '', asc[4] ?? '', asc[5] ?? ''];
  if (!f || f.length !== 6) return null;
  let [d, mon, yy, hh, mm, ss] = [Number(f[0]), (f[1] ?? '').toLowerCase(), Number(f[2]), Number(f[3]), Number(f[4]), Number(f[5])];
  const month = MONTHS.indexOf(mon);
  if (rfc) yy = fullYear(yy, month, d, hh, mm, ss, now);
  if (month < 0 || d < 1 || d > 31 || hh > 23 || mm > 59 || ss > 60) return null;
  const t = Date.UTC(yy, month, d, hh, mm, ss);
  // Reject overflowing dates such as "31 Feb" that Date.UTC would silently roll into March.
  return new Date(t).getUTCDate() === d ? t : null;
}

/**
 * Parse an HTTP `Retry-After` header: whole seconds ("120") or an HTTP-date in any of the three
 * standard formats. Returns whole seconds to wait (rounded up), or null when the value is missing,
 * malformed, empty, negative, already in the past, or longer than 24 hours.
 */
export function parseRetryAfter(header: string | null | undefined, now: number = Date.now()): number | null {
  const v = header?.trim();
  if (!v) return null;
  let seconds: number;
  if (/^\d+$/.test(v)) {
    seconds = Number(v);
  } else {
    const when = parseHttpDate(v, now);
    if (when === null) return null;
    seconds = Math.ceil((when - now) / 1000);
  }
  return Number.isFinite(seconds) && seconds > 0 && seconds <= 86400 ? seconds : null;
}

/** "about 37 seconds", "about 5 minutes", "about 2 hours". */
export function retryMessage(seconds: number | null): string {
  if (seconds === null) return 'Too many requests right now. Please wait a minute and try again.';
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const about = seconds < 60 ? unit(seconds, 'second') : seconds < 3600 ? unit(Math.ceil(seconds / 60), 'minute') : unit(Math.ceil(seconds / 3600), 'hour');
  return `Too many requests right now. Please try again in about ${about}.`;
}

async function getJson<T>(url: string): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), REQUEST_TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch(url, { signal: ctrl.signal });
    } catch {
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      throw new ApiError(
        ctrl.signal.aborted
          ? 'The weather service took too long to respond. Please try again.'
          : offline
            ? 'You appear to be offline. Check your internet connection and try again.'
            : 'Could not reach the weather service. Check your connection and try again.',
      );
    }
    if (!res.ok) {
      if (res.status === 429) {
        throw new ApiError(retryMessage(parseRetryAfter(res.headers.get('retry-after'))));
      }
      let reason = '';
      if (res.status === 400) {
        try {
          reason = str(((await res.json()) as { reason?: unknown }).reason) ?? '';
        } catch {
          /* ignore body */
        }
      }
      throw new ApiError(
        reason ? `The weather service rejected the request: ${reason}` : `The weather service returned an error (${res.status}). Please try again shortly.`,
      );
    }
    try {
      return (await res.json()) as T;
    } catch {
      throw new ApiError(ctrl.signal.aborted ? 'The weather service took too long to respond. Please try again.' : 'The weather service sent an unreadable response.');
    }
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Geocoding ----------
const searchCache = new TtlCache<Location[]>(SEARCH_TTL, MAX_CACHE_ENTRIES);

function toLocation(r: GeoApiResult): Location | null {
  const id = num(r.id);
  const lat = num(r.latitude);
  const lon = num(r.longitude);
  const name = str(r.name);
  if (id === null || lat === null || lon === null || name === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const loc: Location = {
    id: `geo-${id}`,
    name,
    country: str(r.country) ?? str(r.country_code) ?? '',
    latitude: roundCoord(lat),
    longitude: roundCoord(lon),
  };
  const admin1 = str(r.admin1);
  if (admin1) loc.admin1 = admin1;
  const timezone = str(r.timezone);
  if (timezone) loc.timezone = timezone;
  return loc;
}

export function searchCities(query: string): Promise<Location[]> {
  // Invalid or meaningless input (symbols only, implausible numbers, 1 character) never reaches the network.
  const parsed = parseQuery(query);
  if ((parsed.kind !== 'text' && parsed.kind !== 'postal') || (parsed.kind === 'text' && parsed.value.length < 2)) return Promise.resolve([]);
  const q = parsed.value;
  const postal = parsed.kind === 'postal';
  const key = (postal ? 'zip:' : '') + q.toLowerCase();
  const cached = searchCache.get(key);
  if (cached) return cached;

  const params = new URLSearchParams({ name: q, count: '8', language: 'en', format: 'json' });
  const promise: Promise<Location[]> = getJson<{ results?: GeoApiResult[] }>(`${GEO_URL}?${params}`)
    .then((data) => {
      const seen = new Set<string>();
      const out: Location[] = [];
      for (const raw of Array.isArray(data?.results) ? data.results : []) {
        // A numeric search is a postal-code search: keep only places that really have that code, so the
        // geocoder's fuzzy matches (unrelated towns and parks) are never shown.
        if (postal && !(Array.isArray(raw?.postcodes) && raw.postcodes.some((c) => String(c).replace(/[\s-]/g, '') === q))) continue;
        const loc = toLocation(raw);
        if (!loc || seen.has(loc.id)) continue;
        seen.add(loc.id);
        out.push(loc);
      }
      return out;
    })
    .catch((e: unknown) => {
      searchCache.deleteIfCurrent(key, promise); // never cache failures
      throw e;
    });
  searchCache.set(key, promise);
  return promise;
}

// ---------- Forecast ----------
const forecastCache = new TtlCache<Forecast>(FORECAST_TTL, MAX_CACHE_ENTRIES);
/** Requests still on the wire. A forced refresh joins one instead of starting a duplicate. */
const inflight = new Map<string, Promise<Forecast>>();

export function getForecast(lat: number, lon: number, force = false): Promise<Forecast> {
  try {
    validateCoords(lat, lon);
  } catch (e) {
    return Promise.reject(e);
  }
  const rlat = roundCoord(lat);
  const rlon = roundCoord(lon);
  const key = `${rlat},${rlon}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const cached = forecastCache.get(key);
  if (cached && (!force || (forecastCache.age(key) ?? Infinity) < FORCE_COALESCE_MS)) return cached;
  const params = new URLSearchParams({
    latitude: String(rlat),
    longitude: String(rlon),
    timezone: 'auto',
    forecast_days: '7',
    current:
      'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,visibility',
    hourly: 'temperature_2m,precipitation_probability,weather_code,visibility,is_day',
    daily:
      'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,precipitation_sum,uv_index_max',
  });
  const promise: Promise<Forecast> = getJson<ForecastApiResponse>(`${FORECAST_URL}?${params}`)
    .then(normalise)
    .catch((e: unknown) => {
      forecastCache.deleteIfCurrent(key, promise);
      throw e;
    })
    .finally(() => {
      if (inflight.get(key) === promise) inflight.delete(key);
    });
  forecastCache.set(key, promise);
  inflight.set(key, promise);
  return promise;
}

const INCOMPLETE = 'The weather service sent incomplete data. Please try again.';

/** Turn the raw (possibly sparse) response into a fully-defined Forecast; missing values become null. */
export function normalise(raw: ForecastApiResponse): Forecast {
  if (!raw || typeof raw !== 'object' || raw.error) throw new ApiError(str(raw?.reason) ?? INCOMPLETE);
  const c = raw.current ?? {};
  const h = raw.hourly ?? {};
  const d = raw.daily ?? {};
  const hTimes = Array.isArray(h.time) ? h.time : [];
  const dTimes = Array.isArray(d.time) ? d.time : [];

  const nowLocal = str(c.time) ?? hTimes[0] ?? null;
  if (nowLocal === null) throw new ApiError(INCOMPLETE);

  // Both strings are in the location's own zone ("YYYY-MM-DDTHH:mm"), so plain string comparison is correct.
  const nowHour = `${nowLocal.slice(0, 13)}:00`;
  let start = hTimes.findIndex((t) => t >= nowHour);
  if (start < 0) start = Math.max(0, hTimes.length - 24);

  const hourly = hTimes.slice(start, start + 24).map((time, k) => {
    const i = start + k;
    return {
      time,
      temp: num(at(h.temperature_2m, i)),
      code: num(at(h.weather_code, i)),
      pop: num(at(h.precipitation_probability, i)),
      isDay: (num(at(h.is_day, i)) ?? 1) === 1,
    };
  });

  // The first hourly slot is the current hour. Use the live observation for it so the "Now" card
  // always agrees with the big headline temperature and icon (hourly values are model forecasts).
  const first = hourly[0];
  if (first && first.time.slice(0, 13) === nowLocal.slice(0, 13)) {
    const isDay = num(c.is_day);
    hourly[0] = {
      ...first,
      temp: num(c.temperature_2m) ?? first.temp,
      code: num(c.weather_code) ?? first.code,
      isDay: isDay === null ? first.isDay : isDay === 1,
    };
  }

  return {
    timezone: str(raw.timezone) ?? '',
    fetchedAt: Date.now(),
    current: {
      time: nowLocal,
      temp: num(c.temperature_2m),
      feels: num(c.apparent_temperature),
      humidity: num(c.relative_humidity_2m),
      isDay: (num(c.is_day) ?? 1) === 1,
      precip: num(c.precipitation),
      code: num(c.weather_code),
      cloud: num(c.cloud_cover),
      pressure: num(c.pressure_msl),
      windSpeed: num(c.wind_speed_10m),
      windDir: num(c.wind_direction_10m),
      visibility: num(c.visibility) ?? num(at(h.visibility, start)),
    },
    hourly,
    daily: dTimes.map((date, i) => ({
      date,
      code: num(at(d.weather_code, i)),
      max: num(at(d.temperature_2m_max, i)),
      min: num(at(d.temperature_2m_min, i)),
      pop: num(at(d.precipitation_probability_max, i)),
      precipSum: num(at(d.precipitation_sum, i)),
      sunrise: str(at(d.sunrise, i)),
      sunset: str(at(d.sunset, i)),
      uv: num(at(d.uv_index_max, i)),
    })),
  };
}
