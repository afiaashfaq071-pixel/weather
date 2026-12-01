// Unit tests for the pure logic: unit conversions, formatting, time zones, WMO mapping,
// localStorage guards and API response normalisation.   Usage: npm run test:unit
// The TypeScript sources are bundled on the fly with esbuild (already a dev dependency) – no extra tooling.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'atmosphere-unit-'));
await build({
  entryPoints: { query: 'src/utils/query.ts', format: 'src/utils/format.ts', weather: 'src/utils/weather.ts', guards: 'src/utils/guards.ts', api: 'src/api/openMeteo.ts' },
  absWorkingDir: root,
  bundle: true,
  format: 'esm',
  platform: 'node',
  outdir,
  logLevel: 'warning',
});
const load = (n) => import(pathToFileURL(path.join(outdir, `${n}.js`)).href);
const F = await load('format');
const W = await load('weather');
const G = await load('guards');
const A = await load('api');
const Q = await load('query');

let passed = 0;
const failures = [];
function test(name, fn) {
  try {
    fn();
    passed += 1;
  } catch (e) {
    failures.push(name);
    console.log(`FAIL ${name}\n     ${String(e.message).split('\n').slice(0, 3).join('\n     ')}`);
  }
}
const eq = (a, b) => assert.equal(a, b);

// ---------------- temperature ----------------
test('°C display rounds to whole degrees', () => { eq(F.temp(21.4, 'metric'), '21°'); eq(F.temp(21.5, 'metric'), '22°'); eq(F.temp(0, 'metric'), '0°'); });
test('never prints "-0°"', () => { eq(F.temp(-0.3, 'metric'), '0°'); eq(F.temp(-0.1, 'imperial'), '32°'); });
test('°C → °F reference points', () => {
  eq(F.temp(0, 'imperial'), '32°'); eq(F.temp(100, 'imperial'), '212°'); eq(F.temp(-40, 'imperial'), '-40°');
  eq(F.temp(37, 'imperial'), '99°'); eq(F.temp(21, 'imperial'), '70°'); eq(F.temp(9.4, 'imperial'), '49°'); eq(F.temp(-17.8, 'imperial'), '0°');
});
test('cToF is exact', () => { assert.ok(Math.abs(F.cToF(36.6) - 97.88) < 1e-9); });
test('missing / NaN / Infinity temperatures show a dash', () => { for (const v of [null, undefined, NaN, Infinity]) eq(F.temp(v, 'metric'), '—'); });

// ---------------- wind / rain / distance / pressure ----------------
test('wind km/h → mph', () => { eq(F.speed(100, 'imperial'), '62 mph'); eq(F.speed(17.3, 'metric'), '17 km/h'); eq(F.speed(17.3, 'imperial'), '11 mph'); eq(F.speed(0, 'imperial'), '0 mph'); eq(F.speed(null, 'metric'), '—'); });
test('rain mm → inches', () => { eq(F.rain(2.54, 'imperial'), '0.10 in'); eq(F.rain(25.4, 'imperial'), '1.00 in'); eq(F.rain(1.26, 'metric'), '1.3 mm'); eq(F.rain(0.04, 'metric'), '0 mm'); eq(F.rain(0, 'imperial'), '0.00 in'); eq(F.rain(null, 'imperial'), '—'); });
test('visibility m → km / mi', () => {
  eq(F.distance(24140, 'metric'), '24 km'); eq(F.distance(500, 'metric'), '0.5 km'); eq(F.distance(9999, 'metric'), '10.0 km');
  eq(F.distance(24140, 'imperial'), '15 mi'); eq(F.distance(1609.344, 'imperial'), '1.0 mi'); eq(F.distance(200, 'imperial'), '0.1 mi'); eq(F.distance(null, 'metric'), '—');
});
test('pressure hPa → inHg', () => { eq(F.pressure(1013.25, 'metric'), '1013 hPa'); eq(F.pressure(1013.25, 'imperial'), '29.92 inHg'); eq(F.pressure(1011.6, 'imperial'), '29.87 inHg'); eq(F.pressure(undefined, 'metric'), '—'); });
test('percent', () => { eq(F.percent(81), '81%'); eq(F.percent(81.5), '82%'); eq(F.percent(0), '0%'); eq(F.percent(null), '—'); });
test('compass points + wrap-around + negatives', () => {
  const cases = [[0, 'N'], [11, 'N'], [12, 'NNE'], [45, 'NE'], [90, 'E'], [135, 'SE'], [180, 'S'], [225, 'SW'], [270, 'W'], [315, 'NW'], [348.8, 'N'], [359, 'N'], [360, 'N'], [450, 'E'], [-90, 'W']];
  for (const [deg, p] of cases) eq(F.compass(deg), p);
  eq(F.compass(null), '—'); eq(F.compass(NaN), '—');
});

// ---------------- dates, local time, time zones ----------------
test('local ISO strings format without browser-zone shifts', () => {
  eq(F.fmtTime('2026-11-26T07:28'), '7:28 AM'); eq(F.fmtTime('2026-11-26T16:01'), '4:01 PM'); eq(F.fmtTime('2026-11-26T00:05'), '12:05 AM'); eq(F.fmtTime('2026-11-26T12:00'), '12:00 PM');
  eq(F.fmtHour('2026-11-26T17:00'), '5 PM'); eq(F.fmtWeekday('2026-11-26'), 'Thu'); eq(F.fmtMonthDay('2026-11-26'), 'Nov 26'); eq(F.fmtMonthDay('2026-12-01'), 'Dec 1');
});
test('invalid / missing times become a dash instead of throwing', () => { for (const f of [F.fmtTime, F.fmtHour, F.fmtWeekday, F.fmtMonthDay]) { eq(f('garbage'), '—'); eq(f(null), '—'); eq(f(''), '—'); } });
test('daylight length', () => { eq(F.daylight('2026-11-26T07:28', '2026-11-26T16:01'), '8h 33m'); eq(F.daylight(null, '2026-11-26T16:01'), '—'); eq(F.daylight('2026-11-26T16:01', '2026-11-26T07:28'), '—'); eq(F.daylight('x', 'y'), '—'); });
test('"updated" label', () => { const t = 1_000_000; eq(F.agoLabel(t, t + 20_000), 'just now'); eq(F.agoLabel(t, t + 5 * 60_000), '5 min ago'); eq(F.agoLabel(t, t + 3 * 3600_000), '3 h ago'); eq(F.agoLabel(t, t - 5000), 'just now'); });
test('zone clocks are correct for whole-hour, half-hour and quarter-hour zones', () => {
  const at = new Date('2026-11-26T00:30:00Z');
  eq(F.zoneClock('Asia/Tokyo', at).time, '9:30 AM');
  eq(F.zoneClock('Asia/Kolkata', at).time, '6:00 AM');
  eq(F.zoneClock('Asia/Kathmandu', at).time, '6:15 AM');
  eq(F.zoneClock('America/Phoenix', at).time, '5:30 PM');
  eq(F.zoneClock('America/Phoenix', at).date, 'Wednesday, November 25'); // crosses the date line backwards
  eq(F.zoneClock('Asia/Tokyo', at).date, 'Thursday, November 26');
  eq(F.zoneClock('Pacific/Kiritimati', at).date, 'Thursday, November 26'); // UTC+14
});
test('zone clocks follow daylight-saving changes', () => {
  eq(F.zoneClock('Europe/London', new Date('2026-07-01T12:00:00Z')).time, '1:00 PM'); // BST
  eq(F.zoneClock('Europe/London', new Date('2026-12-01T12:00:00Z')).time, '12:00 PM'); // GMT
  eq(F.zoneClock('America/New_York', new Date('2026-07-01T12:00:00Z')).time, '8:00 AM'); // EDT
});
test('unknown / empty zone → null (UI shows a dash)', () => { eq(F.zoneClock('Not/AZone', new Date()), null); eq(F.zoneClock('', new Date()), null); });
test('place labels', () => {
  eq(F.placeLabel({ admin1: 'Illinois', country: 'United States' }), 'Illinois, United States');
  eq(F.placeLabel({ country: 'Japan' }), 'Japan');
  eq(F.placeLabel({ country: '', timezone: 'Asia/Tokyo' }), 'Asia/Tokyo');
  eq(F.placeLabel({ country: '' }, 'America/New_York'), 'America/New York');
  eq(F.placeLabel({ country: '' }), '');
});

// ---------------- WMO codes ----------------
test('every documented WMO code has a label and a matching icon kind', () => {
  const expected = { 0: 'clear', 1: 'clear', 2: 'partly', 3: 'cloudy', 45: 'fog', 48: 'fog', 51: 'drizzle', 53: 'drizzle', 55: 'drizzle', 56: 'drizzle', 57: 'drizzle', 61: 'rain', 63: 'rain', 65: 'rain', 66: 'rain', 67: 'rain', 71: 'snow', 73: 'snow', 75: 'snow', 77: 'snow', 80: 'rain', 81: 'rain', 82: 'rain', 85: 'snow', 86: 'snow', 95: 'thunder', 96: 'thunder', 99: 'thunder' };
  for (const [code, kind] of Object.entries(expected)) {
    eq(W.kindFromCode(Number(code)), kind);
    assert.ok(W.isKnownCode(Number(code)), `code ${code} should be known`);
    assert.notEqual(W.labelFromCode(Number(code)), 'Unknown');
  }
});
test('unrecognised or missing codes are not treated as known conditions', () => {
  for (const c of [4, 10, 44, 100, -1, 1.5]) { eq(W.isKnownCode(c), false); eq(W.labelFromCode(c), 'Unknown'); }
  eq(W.isKnownCode(null), false); eq(W.labelFromCode(null), 'Unknown'); // spec: every unknown OR missing code is labelled "Unknown" (icon still says "Condition unavailable")
});
test('sky backgrounds combine condition and day/night', () => { eq(W.skyKey(0, true), 'clear-day'); eq(W.skyKey(0, false), 'clear-night'); eq(W.skyKey(51, true), 'rain-day'); eq(W.skyKey(95, false), 'thunder-night'); eq(W.skyKey(73, true), 'snow-day'); eq(W.skyKey(45, false), 'fog-night'); });
test('UV bands', () => { const t = [[0, 'Low'], [2.9, 'Low'], [3, 'Moderate'], [5.9, 'Moderate'], [6, 'High'], [7.9, 'High'], [8, 'Very high'], [10.9, 'Very high'], [11, 'Extreme']]; for (const [v, l] of t) eq(W.uvLabel(v), l); eq(W.uvLabel(null), '—'); });

// ---------------- localStorage guards ----------------
test('parseLocation accepts valid and rejects broken records', () => {
  const ok = { id: 'geo-1', name: 'Paris', country: 'France', admin1: 'Île-de-France', latitude: 48.85, longitude: 2.35, timezone: 'Europe/Paris' };
  assert.deepEqual(G.parseLocation(ok), ok);
  for (const bad of [null, undefined, 5, 'x', [], {}, { id: 1 }, { id: 'a', name: '', latitude: 1, longitude: 1 }, { id: 'a', name: 'X', latitude: '1', longitude: 1 }, { id: 'a', name: 'X', latitude: 91, longitude: 0 }, { id: 'a', name: 'X', latitude: 0, longitude: 181 }, { id: 'a', name: 'X', latitude: NaN, longitude: 0 }]) eq(G.parseLocation(bad), undefined);
});
test('parseLocation strips unknown / wrongly-typed extras', () => { const l = G.parseLocation({ id: 'a', name: 'X', country: 5, latitude: 1, longitude: 2, evil: '<script>', isCurrent: 'yes' }); assert.deepEqual(l, { id: 'a', name: 'X', country: '', latitude: 1, longitude: 2 }); });
test('parseLocationList drops invalid items and duplicates', () => {
  const list = G.parseLocationList([{ x: 1 }, 5, null, { id: 'a', name: 'A', country: '', latitude: 1, longitude: 1 }, { id: 'a', name: 'Dup', country: '', latitude: 1, longitude: 1 }, { id: 'b', name: 'B', country: '', latitude: 2, longitude: 2 }]);
  assert.deepEqual(list.map((l) => l.name), ['A', 'B']); eq(G.parseLocationList('nope'), undefined); eq(G.parseLocationList({}), undefined);
});
test('unit / theme guards', () => { eq(G.parseUnit('metric'), 'metric'); eq(G.parseUnit('imperial'), 'imperial'); eq(G.parseUnit('kelvin'), undefined); eq(G.parseTheme('light'), 'light'); eq(G.parseTheme(42), undefined); });

// ---------------- API helpers ----------------
test('coordinates are rounded to 4 decimals', () => { eq(A.roundCoord(40.123456789), 40.1235); eq(A.roundCoord(-93.2982346), -93.2982); eq(A.roundCoord(0), 0); eq(A.roundCoord(51.5), 51.5); });
test('search queries are normalised', () => { eq(A.normaliseQuery('  New   York  '), 'New York'); eq(A.normaliseQuery('\tLondon\n'), 'London'); });

const sample = () => ({
  timezone: 'Europe/London',
  current: { time: '2026-11-26T14:20', temperature_2m: 9.4, relative_humidity_2m: 81, apparent_temperature: 7, is_day: 1, precipitation: 0.4, weather_code: 61, cloud_cover: 88, pressure_msl: 1011.6, wind_speed_10m: 17.3, wind_direction_10m: 225, visibility: 24140 },
  hourly: {
    time: Array.from({ length: 48 }, (_, i) => `2026-11-${26 + Math.floor(i / 24)}T${String(i % 24).padStart(2, '0')}:00`),
    temperature_2m: Array.from({ length: 48 }, (_, i) => i), precipitation_probability: Array.from({ length: 48 }, () => 10), weather_code: Array.from({ length: 48 }, () => 3), visibility: Array.from({ length: 48 }, () => 20000), is_day: Array.from({ length: 48 }, (_, i) => ((i % 24) >= 7 && (i % 24) < 17 ? 1 : 0)),
  },
  daily: { time: ['2026-11-26', '2026-11-27'], weather_code: [61, 3], temperature_2m_max: [13, 12], temperature_2m_min: [6, 5], sunrise: ['2026-11-26T07:28', '2026-11-27T07:30'], sunset: ['2026-11-26T16:01', '2026-11-27T15:59'], precipitation_probability_max: [80, 20], precipitation_sum: [2.1, 0], uv_index_max: [1.2, 1.5] },
});
test('normalise: full response', () => {
  const f = A.normalise(sample());
  eq(f.timezone, 'Europe/London'); eq(f.hourly.length, 24); eq(f.daily.length, 2); eq(f.current.temp, 9.4); eq(f.current.visibility, 24140); eq(f.daily[0].sunrise, '2026-11-26T07:28');
});
test('normalise: hourly list starts at the current hour in the LOCATION’s time zone', () => { const f = A.normalise(sample()); eq(f.hourly[0].time, '2026-11-26T14:00'); eq(f.hourly[23].time, '2026-11-27T13:00'); });
test('normalise: the "Now" slot uses the live observation, later slots keep forecast values', () => {
  const f = A.normalise(sample()); eq(f.hourly[0].temp, 9.4); eq(f.hourly[0].code, 61); eq(f.hourly[0].isDay, true); eq(f.hourly[1].temp, 15); eq(f.hourly[1].code, 3);
});
test('normalise: missing observation falls back to the hourly value', () => { const s = sample(); s.current.temperature_2m = null; s.current.weather_code = undefined; const f = A.normalise(s); eq(f.current.temp, null); eq(f.hourly[0].temp, 14); eq(f.hourly[0].code, 3); });
test('normalise: visibility falls back to the hourly value, then to null', () => { const s = sample(); delete s.current.visibility; eq(A.normalise(s).current.visibility, 20000); delete s.hourly.visibility; eq(A.normalise(s).current.visibility, null); });
test('normalise: sparse / null-filled data never throws and yields nulls', () => {
  const s = sample(); s.current = { time: '2026-11-26T14:20' }; s.hourly.temperature_2m = []; s.daily.temperature_2m_max = [null]; s.daily.sunrise = [];
  const f = A.normalise(s);
  eq(f.current.temp, null); eq(f.current.humidity, null); eq(f.current.windDir, null); eq(f.hourly[1].temp, null); eq(f.daily[0].max, null); eq(f.daily[1].max, null); eq(f.daily[0].sunrise, null);
});
test('normalise: wrong value types are treated as missing', () => { const s = sample(); s.current.temperature_2m = '9.4'; s.current.relative_humidity_2m = NaN; s.daily.sunrise = [123, {}]; const f = A.normalise(s); eq(f.current.temp, null); eq(f.current.humidity, null); eq(f.daily[0].sunrise, null); });
test('normalise: without hourly/daily the app still gets a (partial) forecast', () => { const f = A.normalise({ current: { time: '2026-11-26T14:20', temperature_2m: 5 } }); eq(f.hourly.length, 0); eq(f.daily.length, 0); eq(f.current.temp, 5); eq(f.timezone, ''); });
test('normalise: current time can come from the hourly list', () => { const s = sample(); delete s.current; eq(A.normalise(s).current.time, '2026-11-26T00:00'); });
test('normalise: unusable responses throw an ApiError with a readable message', () => {
  for (const bad of [{}, null, [], 'x', 5, { foo: 1 }]) assert.throws(() => A.normalise(bad), (e) => e instanceof A.ApiError && /incomplete/i.test(e.message));
  assert.throws(() => A.normalise({ error: true, reason: 'Latitude must be in range of -90 to 90°.' }), (e) => e instanceof A.ApiError && /Latitude must be/.test(e.message));
});

// ---- regression: Retry-After (seconds and HTTP-date), unknown WMO codes ----
const NOW = Date.parse('2026-11-26T12:00:00Z');
test('Retry-After: numeric seconds', () => {
  eq(A.parseRetryAfter('37', NOW), 37);
  eq(A.parseRetryAfter(' 120 ', NOW), 120);
});
test('Retry-After: all three HTTP-date formats give the same exact answer', () => {
  eq(A.parseRetryAfter('Thu, 26 Nov 2026 12:01:30 GMT', NOW), 90); // IMF-fixdate
  eq(A.parseRetryAfter('Thursday, 26-Nov-26 12:01:30 GMT', NOW), 90); // RFC 850
  eq(A.parseRetryAfter('Thu Nov 26 12:01:30 2026', NOW), 90); // asctime (GMT, single-digit day padded with a space below)
  eq(A.parseRetryAfter('Thu Nov  5 12:00:20 2026', Date.parse('2026-11-05T12:00:00Z')), 20);
});
test('Retry-After: RFC 850 two-digit year uses the rolling 50-year rule (RFC 9110 §5.6.7)', () => {
  const at = (iso) => Date.parse(iso);
  // Same two digits as "now" always resolve to the current year, in any century (a fixed 70 cut-off breaks these).
  eq(A.parseRetryAfter('Thursday, 26-Nov-26 12:01:30 GMT', at('2026-11-26T12:00:00Z')), 90);
  eq(A.parseRetryAfter('Wednesday, 26-Nov-75 12:01:30 GMT', at('2075-11-26T12:00:00Z')), 90);
  eq(A.parseRetryAfter('Friday, 31-Dec-99 23:59:30 GMT', at('1999-12-31T23:59:00Z')), 30);
  // Across a century boundary: 00 means 2000 when it is 1999 now, and 99 means 1999 when it is 2000 now.
  eq(A.parseRetryAfter('Saturday, 01-Jan-00 00:00:10 GMT', at('1999-12-31T23:59:50Z')), 20);
  // 76 from 2026 is exactly 50 years ahead (kept as 2076, so far future → null); 77 would be >50 → 1977 (past → null).
  eq(A.parseRetryAfter('Monday, 26-Nov-76 12:00:30 GMT', at('2026-11-26T12:00:00Z')), null);
  eq(A.parseRetryAfter('Saturday, 26-Nov-77 12:00:30 GMT', at('2026-11-26T12:00:00Z')), null);
  // A date 30 s ahead is correct whichever century guess applies
  eq(A.parseRetryAfter('Thursday, 26-Nov-26 12:00:30 GMT', at('2026-11-26T12:00:00Z')), 30);
});
test('Retry-After: HTTP-dates are GMT whatever the local time zone is', () => {
  const saved = process.env.TZ;
  try { for (const tz of ['Asia/Karachi', 'America/Los_Angeles', 'UTC']) { process.env.TZ = tz; eq(A.parseRetryAfter('Thu Nov 26 12:02:00 2026', NOW), 120); eq(A.parseRetryAfter('Thu, 26 Nov 2026 12:02:00 GMT', NOW), 120); } } finally { if (saved === undefined) delete process.env.TZ; else process.env.TZ = saved; }
});
test('Retry-After: HTTP-date rounds up to whole seconds', () => eq(A.parseRetryAfter('Thu, 26 Nov 2026 12:00:10 GMT', NOW - 500), 11));
test('Retry-After: invalid values are rejected safely', () => {
  for (const bad of [null, undefined, '', '  ', 'abc', '-5', '0', '1.5', '1e3', '12:30', 'NaN', 'Infinity', '99999999999', 'Thu, 32 Nov 2026 99:99:99 GMT', 'Sat, 31 Feb 2026 12:00:00 GMT', 'Thu, 26 Nov 2026 12:00:00 PST', 'Thu, 26 Nov 2026 12:00:00', '2026-11-26T12:01:00Z', 'Thu Nov 26 25:00:00 2026', 'Thu, 26 Foo 2026 12:01:00 GMT', 'Thu, 26 Nov 2026 11:59:00 GMT', 'Thu, 26 Nov 2026 12:00:00 GMT', 'Fri, 27 Nov 2027 12:00:00 GMT'])
    eq(A.parseRetryAfter(bad, NOW), null);
});
test('Retry message wording (seconds / minutes / hours / fallback)', () => {
  eq(A.retryMessage(1), 'Too many requests right now. Please try again in about 1 second.');
  eq(A.retryMessage(37), 'Too many requests right now. Please try again in about 37 seconds.');
  eq(A.retryMessage(90), 'Too many requests right now. Please try again in about 2 minutes.');
  eq(A.retryMessage(7200), 'Too many requests right now. Please try again in about 2 hours.');
  eq(A.retryMessage(null), 'Too many requests right now. Please wait a minute and try again.');
});
test('unknown WMO codes are never thunderstorms; they are neutral', () => {
  for (const c of [100, 101, 150, 200, 1000, 97, 98, 94, 4, 10, 60, 62, -1, 61.5, 95.5, NaN, Infinity]) {
    eq(W.kindFromCode(c), 'cloudy');
    eq(W.isKnownCode(c), false);
    eq(W.skyKey(c, true), 'cloudy-day');
    eq(W.labelFromCode(c), 'Unknown');
  }
  eq(W.kindFromCode(null), 'cloudy');
});
test('real thunderstorm codes (95, 96, 99) still map to thunder', () => {
  for (const c of [95, 96, 99]) { eq(W.kindFromCode(c), 'thunder'); eq(W.isKnownCode(c), true); }
});

// ---- search input validation ----
test('parseQuery: empty / whitespace', () => { for (const v of ['', ' ', '\t\n  ']) assert.deepEqual(Q.parseQuery(v), { kind: 'empty', value: '' }); });
test('parseQuery: symbols only are invalid (never searched)', () => {
  for (const v of ['///,,,', '@@@@', '!!!', '---', '...', '#$%^&*', '( )', '“”', ' - ', '¿?', '€£¥', '😀😀']) eq(Q.parseQuery(v).kind, 'symbols');
});
test('parseQuery: numbers → postal code (3–10 digits) or bad number', () => {
  for (const v of ['987655', '65545', '91786', '123', ' 91786 ', '1234567890']) eq(Q.parseQuery(v).kind, 'postal');
  eq(Q.parseQuery(' 91786 ').value, '91786');
  eq(Q.parseQuery('123 45').value, '12345');
  eq(Q.parseQuery('123-45').value, '12345');
  for (const v of ['1', '12', '12345678901', '0']) eq(Q.parseQuery(v).kind, 'badnumber');
});
test('parseQuery: real place names are untouched (spaces, hyphen, apostrophe, accents, other scripts)', () => {
  for (const v of ['Lahore', 'London', 'New York', 'Tokyo', 'São Paulo', 'Saint-Étienne', "Xi'an", "St. John’s", 'Washington, D.C.', '東京', 'Москва', 'القاهرة', 'Zürich', 'Wrocław', 'Ho Chi Minh City', 'Sault Ste. Marie', 'SW1A 1AA', 'K1A 0B1', 'A1'])
    assert.deepEqual(Q.parseQuery(v), { kind: 'text', value: v }, v);
});
test('parseQuery: stray punctuation and whitespace around a name is removed', () => {
  eq(Q.parseQuery('  New   York  ').value, 'New York');
  eq(Q.parseQuery('///Tokyo').value, 'Tokyo');
  eq(Q.parseQuery('London!!!').value, 'London');
  eq(Q.parseQuery('@Lahore#').value, 'Lahore');
  eq(Q.parseQuery('Lon<script>don').value, 'Lon script don');
  eq(Q.parseQuery('"Paris"').value, 'Paris');
});
test('parseQuery is idempotent (what is sent can be re-parsed to the same value)', () => {
  for (const v of ['///Tokyo', "St. John’s", '123 45', 'New   York!!', 'Lon<x>don']) { const a = Q.parseQuery(v); eq(Q.parseQuery(a.value).value, a.value); }
});
// Async checks (no network is touched: invalid input is rejected and short queries return immediately).
try {
  for (const [la, lo] of [[NaN, 0], [91, 0], [0, 181], [Infinity, 0]]) await assert.rejects(A.getForecast(la, lo), (e) => e instanceof A.ApiError);
  passed += 1;
} catch (e) { failures.push('getForecast invalid coordinates'); console.log('FAIL getForecast invalid coordinates', e.message); }
try {
  // Invalid input must not touch the network at all: any fetch call fails this test.
  const realFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = () => { calls += 1; return Promise.reject(new Error('network must not be used')); };
  try {
    for (const bad of ['', '   ', '///,,,', '@@@@', '!!!', '1', '12', '12345678901', 'a', ' x ', '“”']) assert.deepEqual(await A.searchCities(bad), [], bad);
  } finally { globalThis.fetch = realFetch; }
  eq(calls, 0);
  passed += 1;
} catch (e) { failures.push('searchCities rejects invalid input without a request'); console.log('FAIL searchCities rejects invalid input without a request', e.message); }
try {
  // Postal-code search keeps only places that really carry that code (the geocoder's fuzzy matches are dropped).
  const realFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = (url) => {
    seen.push(String(url));
    return Promise.resolve(new Response(JSON.stringify({ results: [
      { id: 1, name: 'Upland', latitude: 34.1, longitude: -117.6, country: 'United States', postcodes: ['91784', '91786'] },
      { id: 2, name: 'Great Belt Park', latitude: 55.3, longitude: 11, country: 'Denmark' },
      { id: 3, name: 'Elsewhere', latitude: 10, longitude: 10, country: 'X', postcodes: ['917861', '1786'] },
      { id: 4, name: 'Spaced', latitude: 11, longitude: 11, country: 'Y', postcodes: ['917 86'] },
    ] }), { status: 200, headers: { 'content-type': 'application/json' } }));
  };
  try {
    const r = await A.searchCities(' 91786 ');
    assert.deepEqual(r.map((x) => x.name), ['Upland', 'Spaced']);
    eq(seen.length, 1);
    assert.match(seen[0], /name=91786&/);
    // a text query is NOT filtered by postcodes
    const t = await A.searchCities('Great Belt');
    eq(t.length, 4);
    // symbols around a name are stripped before the request
    await A.searchCities('///Tokyo!!!');
    assert.match(seen.at(-1), /name=Tokyo&/);
  } finally { globalThis.fetch = realFetch; }
  passed += 1;
} catch (e) { failures.push('searchCities postal filtering'); console.log('FAIL searchCities postal filtering', e.message); }
try {
  assert.deepEqual(await A.searchCities('a'), []); // too short → no request at all
  passed += 1;
} catch (e) { failures.push('searchCities short query'); console.log('FAIL searchCities short query', e.message); }

fs.rmSync(outdir, { recursive: true, force: true });
console.log(`\n${passed} unit tests passed${failures.length ? `, ${failures.length} FAILED: ${failures.join('; ')}` : ''}`);
process.exit(failures.length ? 1 : 0);
