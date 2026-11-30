import type { Unit } from '../types';

const DASH = '—';
const r = (n: number) => Math.round(n);

/** True for a real, finite number (rejects null, undefined and NaN). */
export const isNum = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** Values come from the API in °C, km/h, mm, m and hPa; these convert for display. */
export const cToF = (c: number) => (c * 9) / 5 + 32;

export function temp(c: number | null, unit: Unit): string {
  if (!isNum(c)) return DASH;
  // `|| 0` turns a rounded -0 into 0 so we never print "-0°".
  return `${r(unit === 'metric' ? c : cToF(c)) || 0}°`;
}

export function speed(kmh: number | null, unit: Unit): string {
  if (!isNum(kmh)) return DASH;
  return unit === 'metric' ? `${r(kmh)} km/h` : `${r(kmh * 0.621371)} mph`;
}

export function rain(mm: number | null, unit: Unit): string {
  if (!isNum(mm)) return DASH;
  return unit === 'metric' ? `${Math.round(mm * 10) / 10} mm` : `${(mm / 25.4).toFixed(2)} in`;
}

export function distance(m: number | null, unit: Unit): string {
  if (!isNum(m)) return DASH;
  if (unit === 'metric') {
    const km = m / 1000;
    return `${km >= 10 ? r(km) : km.toFixed(1)} km`;
  }
  const mi = m / 1609.344;
  return `${mi >= 10 ? r(mi) : mi.toFixed(1)} mi`;
}

export function pressure(hpa: number | null, unit: Unit): string {
  if (!isNum(hpa)) return DASH;
  return unit === 'metric' ? `${r(hpa)} hPa` : `${(hpa * 0.02953).toFixed(2)} inHg`;
}

export const percent = (v: number | null) => (isNum(v) ? `${r(v)}%` : DASH);

const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export function compass(deg: number | null): string {
  if (!isNum(deg)) return DASH;
  const norm = ((deg % 360) + 360) % 360;
  return POINTS[r(norm / 22.5) % 16] ?? DASH;
}

// ---- Local time strings ("2026-11-26T10:00") from Open-Meteo are already in the location's zone.
// We parse them as UTC and format with timeZone "UTC" so the browser's zone never shifts them.
export function parseLocal(s: string): Date {
  return new Date(s.length === 10 ? `${s}T00:00Z` : `${s}Z`);
}
const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', { ...o, timeZone: 'UTC' });
const F_TIME = fmt({ hour: 'numeric', minute: '2-digit' });
const F_HOUR = fmt({ hour: 'numeric' });
const F_WEEKDAY = fmt({ weekday: 'short' });
const F_MD = fmt({ month: 'short', day: 'numeric' });

/** Format a local-time string, or "—" when it is missing/unparseable (Intl would otherwise throw). */
function safe(f: Intl.DateTimeFormat, s: string | null): string {
  if (!s) return DASH;
  const d = parseLocal(s);
  return Number.isNaN(d.getTime()) ? DASH : f.format(d);
}
export const fmtTime = (s: string | null) => safe(F_TIME, s);
export const fmtHour = (s: string | null) => safe(F_HOUR, s);
export const fmtWeekday = (s: string | null) => safe(F_WEEKDAY, s);
export const fmtMonthDay = (s: string | null) => safe(F_MD, s);

export function daylight(sunrise: string | null, sunset: string | null): string {
  if (!sunrise || !sunset) return DASH;
  const mins = Math.round((parseLocal(sunset).getTime() - parseLocal(sunrise).getTime()) / 60000);
  if (!Number.isFinite(mins) || mins <= 0) return DASH;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

export function agoLabel(ts: number, now = Date.now()): string {
  const m = Math.max(0, Math.round((now - ts) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return `${Math.round(m / 60)} h ago`;
}

/** Live clock for a given IANA zone; null if the zone is missing or unknown. */
export function zoneClock(timeZone: string, now = new Date()): { time: string; date: string } | null {
  try {
    return {
      time: new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(now),
      date: new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' }).format(now),
    };
  } catch {
    return null;
  }
}

export const prettyZone = (tz: string) => tz.replace(/_/g, ' ');

/** Secondary line for a place: "Region, Country", else its time zone (GPS locations), else "". */
export function placeLabel(loc: { admin1?: string | undefined; country: string; timezone?: string | undefined }, fallbackTz?: string): string {
  const region = [loc.admin1, loc.country].filter(Boolean).join(', ');
  if (region) return region;
  const tz = loc.timezone || fallbackTz;
  return tz ? prettyZone(tz) : '';
}
