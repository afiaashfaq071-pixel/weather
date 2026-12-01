// Shared test fixtures: Open-Meteo-shaped responses + a network mock for Playwright.
// Only requests to *.open-meteo.com are intercepted; the application bundle itself is never modified.
// ---------- fixtures ----------
export const PLACES = {
  lah: [{ id: 1172451, name: 'Lahore', latitude: 31.558, longitude: 74.35071, country: 'Pakistan', admin1: 'Punjab', timezone: 'Asia/Karachi' }],
  new: [{ id: 5128581, name: 'New York', latitude: 40.71427, longitude: -74.00597, country: 'United States', admin1: 'New York', timezone: 'America/New_York' }],
  'são': [{ id: 3448439, name: 'São Paulo', latitude: -23.5475, longitude: -46.63611, country: 'Brazil', admin1: 'São Paulo', timezone: 'America/Sao_Paulo' }],
  'saint-': [{ id: 2980291, name: 'Saint-Étienne', latitude: 45.43389, longitude: 4.39, country: 'France', admin1: 'Auvergne-Rhône-Alpes', timezone: 'Europe/Paris' }],
  "xi'": [{ id: 1790630, name: "Xi'an", latitude: 34.25833, longitude: 108.92861, country: 'China', admin1: 'Shaanxi', timezone: 'Asia/Shanghai' }],
  'st. ': [{ id: 6094817, name: "St. John's", latitude: 47.5649, longitude: -52.7093, country: 'Canada', admin1: 'Newfoundland and Labrador', timezone: 'America/St_Johns' }],
  spr: [
    { id: 4409896, name: 'Springfield', latitude: 37.2153299, longitude: -93.2982346, country: 'United States', admin1: 'Missouri' },
    { id: 4250542, name: 'Springfield', latitude: 39.80172, longitude: -89.64371, country: 'United States', admin1: 'Illinois' },
    { id: 2638419, name: 'Springfield', latitude: 51.7333, longitude: 0.4667, country: 'United Kingdom', admin1: 'England' },
  ],
  par: [{ id: 2988507, name: 'Paris', latitude: 48.85341, longitude: 2.3488, country: 'France', admin1: 'Île-de-France' }],
  lon: [{ id: 2643743, name: 'London', latitude: 51.50853, longitude: -0.12574, country: 'United Kingdom', admin1: 'England' }],
  tok: [{ id: 1850147, name: 'Tokyo', latitude: 35.6895, longitude: 139.69171, country: 'Japan', admin1: 'Tokyo' }],
  ber: [{ id: 2950159, name: 'Berlin', latitude: 52.52437, longitude: 13.41053, country: 'Germany', admin1: 'Berlin' }],
  rom: [{ id: 3169070, name: 'Rome', latitude: 41.89193, longitude: 12.51133, country: 'Italy', admin1: 'Lazio' }],
  mad: [{ id: 3117735, name: 'Madrid', latitude: 40.4165, longitude: -3.70256, country: 'Spain', admin1: 'Madrid' }],
  del: [{ id: 1273294, name: 'Delhi', latitude: 28.65195, longitude: 77.23149, country: 'India', admin1: 'Delhi' }],
  near: [
    { id: 9001, name: 'Nearby A', latitude: 40.12345678, longitude: -75.5, country: 'United States', admin1: 'Pennsylvania' },
    { id: 9002, name: 'Nearby B', latitude: 40.12456789, longitude: -75.5, country: 'United States', admin1: 'Pennsylvania' },
  ],
  zzz: [{ id: 9101, name: 'Zzzville', latitude: 10.5, longitude: 20.5, country: 'Nowhere', admin1: 'Zed' }],
  lond: [{ id: 9201, name: 'Slow Lond', latitude: 11.5, longitude: 21.5, country: 'Nowhere' }],
  londo: [{ id: 9202, name: 'Fast Londo', latitude: 12.5, longitude: 22.5, country: 'Nowhere' }],
};
export const DELAY = { zzz: 1200, lond: 1500 };

export const tzFor = (lat) =>
  Math.abs(lat - 35.6762) < 0.5 || Math.abs(lat - 35.6895) < 0.5 ? 'Asia/Tokyo'
  : lat > 28 && lat < 29 ? 'Asia/Kolkata'
  : lat > 51 ? 'Europe/London'
  : lat > 48 ? 'Europe/Paris'
  : lat > 40 && lat < 41 ? 'America/New_York'
  : lat > 36 && lat < 40 ? 'America/Chicago'
  : 'UTC';

export function localWall(tz, offsetMs = 0) {
  const s = new Intl.DateTimeFormat('sv-SE', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(Date.now() + offsetMs));
  return s.replace(' ', 'T'); // "YYYY-MM-DDTHH:mm"
}
export const pad = (n) => String(n).padStart(2, '0');
export const addDays = (ymd, n) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

export function forecast(lat, variant = 'normal') {
  const tz = tzFor(lat);
  const now = localWall(tz);
  const today = now.slice(0, 10);
  const base = lat > 51 ? 9.4 : lat > 48 ? 20 : lat > 35 && lat < 36 ? 15 : 12;
  const hourly = { time: [], temperature_2m: [], precipitation_probability: [], weather_code: [], visibility: [], is_day: [] };
  for (let day = 0; day < 7; day++)
    for (let h = 0; h < 24; h++) {
      const i = day * 24 + h;
      hourly.time.push(`${addDays(today, day)}T${pad(h)}:00`);
      hourly.temperature_2m.push(base + Math.sin(i / 4) * 3);
      hourly.precipitation_probability.push((i * 7) % 90);
      hourly.weather_code.push([3, 61, 2, 0, 95, 71, 45][Math.floor(i / 5) % 7]);
      hourly.visibility.push(24140);
      hourly.is_day.push(h >= 7 && h < 17 ? 1 : 0);
    }
  const daily = { time: [], weather_code: [], temperature_2m_max: [], temperature_2m_min: [], sunrise: [], sunset: [], precipitation_probability_max: [], precipitation_sum: [], uv_index_max: [] };
  for (let i = 0; i < 7; i++) {
    const date = addDays(today, i);
    daily.time.push(date);
    daily.weather_code.push([61, 3, 0, 95, 71, 2, 45][i]);
    daily.temperature_2m_max.push(base + 4 + i);
    daily.temperature_2m_min.push(base - 3 - (i % 3));
    daily.sunrise.push(`${date}T07:28`);
    daily.sunset.push(`${date}T16:01`);
    daily.precipitation_probability_max.push(20 + i * 10);
    daily.precipitation_sum.push(i * 1.3);
    daily.uv_index_max.push(1.2 + i);
  }
  const current = { time: now, temperature_2m: base, relative_humidity_2m: 81, apparent_temperature: base - 2.4, is_day: 1, precipitation: 0.4, weather_code: lat > 51 ? 61 : 3, cloud_cover: 88, pressure_msl: 1011.6, wind_speed_10m: 17.3, wind_direction_10m: 225, visibility: 24140 };
  const body = { latitude: lat, longitude: 0, timezone: tz, current, hourly, daily };

  if (variant === 'sparse') {
    Object.assign(current, { temperature_2m: null, weather_code: null, wind_direction_10m: null, relative_humidity_2m: null });
    delete current.pressure_msl;
    delete current.visibility;
    delete hourly.visibility;
    hourly.temperature_2m = hourly.temperature_2m.map((v, i) => (i % 3 === 0 ? null : v));
    hourly.weather_code = hourly.weather_code.map(() => null);
    daily.temperature_2m_max = daily.temperature_2m_max.map((v, i) => (i % 2 ? null : v));
    daily.temperature_2m_min = daily.temperature_2m_min.map(() => null);
    daily.sunrise = daily.sunrise.map(() => null);
    daily.uv_index_max = daily.uv_index_max.map(() => null);
    daily.precipitation_probability_max = daily.precipitation_probability_max.map(() => null);
    daily.precipitation_sum = daily.precipitation_sum.map(() => null);
  } else if (variant === 'minimal') {
    delete body.hourly;
    delete body.daily;
    body.current = { time: now, temperature_2m: 5 };
  } else if (variant === 'unknowncode') {
    current.weather_code = 4; // not a WMO code the app knows
    hourly.weather_code = hourly.weather_code.map(() => 4);
    daily.weather_code = daily.weather_code.map(() => 4);
  } else if (variant === 'code100' || variant === 'code97') {
    // Codes above 95 that are NOT thunderstorms in the WMO table (previously `>= 95` drew thunder for them).
    const c = variant === 'code100' ? 100 : 97;
    current.weather_code = c;
    hourly.weather_code = hourly.weather_code.map(() => c);
    daily.weather_code = daily.weather_code.map(() => c);
  } else if (variant === 'hourdiff') {
    // The hourly value for the current hour differs from the live observation (as in real life).
    const idx = Number(now.slice(11, 13));
    hourly.temperature_2m[idx] = base + 7;
    hourly.weather_code[idx] = 95;
  } else if (variant === 'badtimes') {
    daily.sunrise = daily.sunrise.map(() => 'garbage');
    daily.time[2] = 'not-a-date';
    hourly.time[Number(now.slice(11, 13))] = 'nope';
  }
  return body;
}

// ---------- network mock (only Open-Meteo hosts) ----------
export function makeState() {
  return { variant: 'normal', failGeo: false, failForecast: false, abortGeo: false, failForecastFor: new Set(), offline: false, forecastStatus: 0, retryAfter: '', rawForecastBody: null, forecastDelay: 0, geoDelay: 0, log: [] };
}
export async function installMocks(context, state) {
  await context.route(/open-meteo\.com/, async (route) => {
    const u = new URL(route.request().url());
    if (state.offline) return route.abort('internetdisconnected');
    const json = (o, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(o) });
    if (u.host.startsWith('geocoding')) {
      const name = (u.searchParams.get('name') ?? '').toLowerCase();
      state.log.push({ kind: 'geo', name });
      if (state.geoDelay) await new Promise((r) => setTimeout(r, state.geoDelay));
      if (state.abortGeo) return route.abort('failed');
      if (state.failGeo) return json({ error: true, reason: 'boom' }, 500);
      if (name === '91786') return json({ results: [
        { id: 5404476, name: 'Upland', latitude: 34.09751, longitude: -117.64839, country: 'United States', country_code: 'US', admin1: 'California', timezone: 'America/Los_Angeles', postcodes: ['91784', '91785', '91786'] },
        { id: 7777001, name: 'Great Belt Park', latitude: 55.3, longitude: 11.0, country: 'Denmark', country_code: 'DK', admin1: 'Zealand', timezone: 'Europe/Copenhagen' },
      ] });
      const key = ['londo', 'lond', 'zzz', 'spr', 'par', 'lon', 'tok', 'ber', 'rom', 'mad', 'del', 'near', 'lah', 'new', 'são', 'saint-', "xi'", 'st. '].find((k) => name.startsWith(k));
      if (key && DELAY[key]) await new Promise((r) => setTimeout(r, DELAY[key]));
      return key ? json({ results: PLACES[key] }) : json({ generationtime_ms: 0.3 }); // real API omits `results` when empty
    }
    const lat = parseFloat(u.searchParams.get('latitude'));
    const lon = parseFloat(u.searchParams.get('longitude'));
    state.log.push({ kind: 'forecast', lat: u.searchParams.get('latitude'), lon: u.searchParams.get('longitude'), tz: u.searchParams.get('timezone'), days: u.searchParams.get('forecast_days') });
    if (state.forecastDelay) await new Promise((r) => setTimeout(r, state.forecastDelay));
    if (state.forecastStatus) return route.fulfill({ status: state.forecastStatus, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-expose-headers': 'retry-after', ...(state.retryAfter ? { 'retry-after': state.retryAfter } : {}) }, body: '{"error":true,"reason":"limit"}' });
    if (state.rawForecastBody !== null) return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: state.rawForecastBody });
    if (state.failForecast || state.failForecastFor.has(Math.round(lat))) return json({ error: true, reason: 'Internal error' }, 500);
    return json(forecast(lat, state.variant));
  });
}

