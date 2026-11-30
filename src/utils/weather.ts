import type { WeatherKind } from '../types';

/** WMO weather interpretation codes → kind + label. */
export function kindFromCode(code: number | null): WeatherKind {
  // Unknown / missing codes get the neutral kind — never a dramatic one such as thunder.
  if (!isKnownCode(code)) return 'cloudy';
  if (code === 0 || code === 1) return 'clear';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code === 95 || code === 96 || code === 99) return 'thunder';
  return 'cloudy';
}

const LABELS: Record<number, string> = {
  0: 'Clear sky',
  1: 'Mainly clear',
  2: 'Partly cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime fog',
  51: 'Light drizzle',
  53: 'Drizzle',
  55: 'Heavy drizzle',
  56: 'Freezing drizzle',
  57: 'Heavy freezing drizzle',
  61: 'Light rain',
  63: 'Rain',
  65: 'Heavy rain',
  66: 'Freezing rain',
  67: 'Heavy freezing rain',
  71: 'Light snow',
  73: 'Snow',
  75: 'Heavy snow',
  77: 'Snow grains',
  80: 'Light showers',
  81: 'Showers',
  82: 'Violent showers',
  85: 'Snow showers',
  86: 'Heavy snow showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm with hail',
  99: 'Severe thunderstorm with hail',
};

/** True only for WMO codes the app can describe; anything else must not be drawn as a made-up condition. */
export function isKnownCode(code: number | null): code is number {
  return code !== null && Object.prototype.hasOwnProperty.call(LABELS, code);
}

export function labelFromCode(code: number | null): string {
  return code != null && isKnownCode(code) ? (LABELS[code] ?? 'Unknown') : 'Unknown';
}

/** Background key, e.g. "rain-night". */
export function skyKey(code: number | null, isDay: boolean): string {
  const kind = kindFromCode(code);
  const group = kind === 'drizzle' ? 'rain' : kind;
  return `${group}-${isDay ? 'day' : 'night'}`;
}

export function uvLabel(uv: number | null): string {
  if (uv == null) return '—';
  if (uv < 3) return 'Low';
  if (uv < 6) return 'Moderate';
  if (uv < 8) return 'High';
  if (uv < 11) return 'Very high';
  return 'Extreme';
}
