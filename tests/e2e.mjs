// End-to-end checks in headless Chromium.   Usage: npm run build && npm run test:e2e
//
// The app is served from dist/ over http://127.0.0.1 and ONLY the calls to *.open-meteo.com are intercepted and
// answered with fixtures shaped like the real API (so failures, empty results, sparse data, slow answers and
// GPS can be exercised deterministically). The app itself is untouched – nothing is mocked inside the bundle.
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from '../scripts/serve.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// ---------- tiny assertion helpers ----------
const results = [];
const ok = (name, cond, detail = '') => {
  results.push({ name, pass: !!cond });
  console.log(`${cond ? 'PASS' : 'FAIL'} ${name}${!cond && detail ? `  → ${detail}` : ''}`);
};
const section = (t) => console.log(`\n== ${t}`);

import { PLACES, DELAY, tzFor, localWall, pad, forecast, makeState, installMocks } from './helpers.mjs';

// ---------- harness ----------
const server = createServer(path.join(root, 'dist'));
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
const problems = []; // console errors / uncaught exceptions
const IGNORED = /Failed to load resource|net::ERR|Geolocation/i; // browser logs for the failures we inject on purpose

async function newPage({ width = 1440, height = 900, geo, permissions = ['geolocation'], init, initArg, state: initialState, mobile = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: mobile ? 2 : 1,
    hasTouch: mobile,
    permissions,
    ...(geo ? { geolocation: geo } : {}),
  });
  const state = Object.assign(makeState(), initialState ?? {});
  await installMocks(context, state);
  const page = await context.newPage();
  const tag = `${width}px`;
  page.on('console', (m) => m.type() === 'error' && !IGNORED.test(m.text()) && problems.push(`[console ${tag}] ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`[pageerror ${tag}] ${e.message}`));
  if (init) await page.addInitScript(init, initArg);
  return { page, context, state };
}
const shot = (page, name) => (SHOTS ? page.screenshot({ path: path.join(SHOTS, `${name}.png`) }) : null);
const toLoc = (p) => ({ id: `geo-${p.id}`, name: p.name, country: p.country, admin1: p.admin1, latitude: Math.round(p.latitude * 1e4) / 1e4, longitude: Math.round(p.longitude * 1e4) / 1e4 });
const POP = ['par', 'tok', 'ber', 'rom'].map((k) => toLoc(PLACES[k][0]));
const seedStorage = (seed) => { for (const [k, v] of Object.entries(seed)) localStorage.setItem(`atmosphere.${k}`, JSON.stringify(v)); };
const searchStatus = (page) => page.locator('div.relative:has(> div > input[role=combobox]) > [role=status]');
const forecasts = (state) => state.log.filter((l) => l.kind === 'forecast');
const input = (page) => page.locator('input[role=combobox]');
const options = (page) => page.locator('[role=option]');
const h1 = async (page) => (await page.locator('h1').first().innerText()).trim();
const waitCity = (page, name) => page.waitForFunction((n) => document.querySelector('h1')?.textContent?.trim() === n, name);

try {
  // =====================================================================
  section('1. Boot, layout, request parameters');
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    ok('default city renders', (await h1(page)) === 'London');
    ok('shows 24 hourly cards', (await page.locator('section[aria-labelledby=hourly-h] li').count()) === 24);
    ok('shows 7 daily rows', (await page.locator('section[aria-labelledby=daily-h] li').count()) === 7);
    ok('toolbar rendered once (no duplicated controls)', (await page.locator('button[aria-label="Refresh weather"]').count()) === 1);
    const f = forecasts(state)[0];
    ok('forecast uses timezone=auto and 7 days', f?.tz === 'auto' && f?.days === '7', JSON.stringify(f));
    ok('document title shows temp + city', /London/.test(await page.title()) && /°/.test(await page.title()), await page.title());
    await page.waitForTimeout(700);
    await shot(page, 'desktop-dark');
  }

  // =====================================================================
  section('2. Coordinate precision and caching');
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const pick = async (q, label) => {
      await input(page).fill(q);
      await options(page).filter({ hasText: label }).first().waitFor();
      await options(page).filter({ hasText: label }).first().click();
    };
    await pick('Spr', 'Missouri');
    await waitCity(page, 'Springfield');
    const f = forecasts(state).at(-1);
    ok('request coordinates rounded to 4 decimals', f.lat === '37.2153' && f.lon === '-93.2982', JSON.stringify(f));
    ok('no long float noise in any request', forecasts(state).every((x) => /^-?\d+(\.\d{1,4})?$/.test(x.lat) && /^-?\d+(\.\d{1,4})?$/.test(x.lon)));

    await pick('near', 'Nearby A');
    await waitCity(page, 'Nearby A');
    const n1 = forecasts(state).length;
    await pick('near', 'Nearby B');
    await waitCity(page, 'Nearby B');
    ok('places ~130 m apart get separate forecasts (were merged by 2-decimal key)', forecasts(state).length === n1 + 1, `${forecasts(state).length} vs ${n1}`);
    const lats = forecasts(state).slice(-2).map((x) => x.lat);
    ok('…with distinct rounded latitudes', lats[0] === '40.1235' && lats[1] === '40.1246', lats.join(','));

    const n2 = forecasts(state).length;
    await pick('near', 'Nearby A');
    await waitCity(page, 'Nearby A');
    await page.waitForTimeout(300);
    ok('revisiting a city reuses the cached forecast', forecasts(state).length === n2);
    const geoBefore = state.log.filter((l) => l.kind === 'geo').length;
    await input(page).fill('near');
    await options(page).first().waitFor();
    ok('repeating a search reuses cached results (no 2nd geocode call)', state.log.filter((l) => l.kind === 'geo').length === geoBefore);
    await page.keyboard.press('Escape');

    await page.waitForTimeout(1000); // (forced refreshes inside 0.8 s are deliberately coalesced)
    const n3 = forecasts(state).length;
    await page.click('button[aria-label="Refresh weather"]');
    await page.waitForTimeout(500);
    ok('Refresh bypasses the cache with exactly one new request', forecasts(state).length === n3 + 1);
  }

  // =====================================================================
  section('3. Search: stale results, empty, errors, accessibility');
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const box = input(page);

    // Accessibility attributes
    await box.fill('Spr');
    await options(page).first().waitFor();
    ok('combobox exposes aria-expanded=true with results', (await box.getAttribute('aria-expanded')) === 'true');
    ok('combobox has aria-autocomplete + haspopup', (await box.getAttribute('aria-autocomplete')) === 'list' && (await box.getAttribute('aria-haspopup')) === 'listbox');
    const listId = await box.getAttribute('aria-controls');
    ok('aria-controls points at the rendered listbox', !!listId && (await page.locator(`[id="${listId}"]`).count()) === 1);
    const act0 = await box.getAttribute('aria-activedescendant');
    ok('aria-activedescendant targets the selected option', !!act0 && (await page.locator('[role=option][aria-selected=true]').getAttribute('id')) === act0);
    await page.keyboard.press('ArrowDown');
    const act1 = await box.getAttribute('aria-activedescendant');
    ok('ArrowDown moves the active descendant', act1 !== act0);
    await page.keyboard.press('End');
    ok('End jumps to the last option', (await page.locator('[role=option][aria-selected=true]').innerText()).includes('England'));
    await page.keyboard.press('Home');
    ok('Home jumps to the first option', (await page.locator('[role=option][aria-selected=true]').innerText()).includes('Missouri'));
    ok('live region announces result count', /3 results/.test(await searchStatus(page).first().innerText()));
    ok('same-name cities are told apart by region', (await options(page).allInnerTexts()).filter((t) => /Springfield/.test(t)).length === 3 && (await options(page).nth(1).innerText()).includes('Illinois'));
    await page.keyboard.press('Escape');
    ok('Escape closes the list', (await box.getAttribute('aria-expanded')) === 'false');
    await page.keyboard.press('ArrowDown');
    ok('ArrowDown re-opens it', (await box.getAttribute('aria-expanded')) === 'true');
    await page.keyboard.press('Tab');
    ok('Tab closes it', (await box.getAttribute('aria-expanded')) === 'false');

    // Keyboard selection
    await box.fill('Spr');
    await options(page).first().waitFor();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await waitCity(page, 'Springfield');
    ok('keyboard selection opens the chosen same-name city (Illinois)', (await page.locator('section[aria-label="Current weather"]').innerText()).includes('Illinois'));
    ok('selection cleared the input', (await box.inputValue()) === '');

    // Stale results
    await box.fill('Par');
    await options(page).first().waitFor();
    await box.fill('Zzz'); // answered after 1.2 s
    await page.waitForTimeout(550);
    ok('previous query’s results are hidden while the new one loads', (await options(page).count()) === 0);
    ok('input reports aria-busy while loading', (await box.getAttribute('aria-busy')) === 'true');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    ok('Enter while loading does NOT open the stale result (Paris)', (await h1(page)) === 'Springfield');
    await options(page).filter({ hasText: 'Zzzville' }).first().waitFor();
    ok('new results appear when ready', (await options(page).count()) === 1);

    // Out-of-order responses: slow "Lond" must not overwrite fast "Londo"
    await box.fill('Lond');
    await page.waitForTimeout(500);
    await box.fill('Londo');
    await options(page).filter({ hasText: 'Fast Londo' }).first().waitFor();
    await page.waitForTimeout(1500);
    const texts = await options(page).allInnerTexts();
    ok('late response of an older query is ignored', texts.length === 1 && texts[0].includes('Fast Londo'), texts.join('|'));
    await box.fill('');
    await page.keyboard.press('Escape');

    // Short query hint, empty results
    await box.fill('S');
    ok('1-character query shows a hint, not results', (await page.getByText('enter at least 2 characters').count()) === 1 && (await options(page).count()) === 0);
    await box.fill('qqxxyy');
    await page.locator('p:has-text("No locations found")').waitFor();
    ok('empty results show a friendly message', true);
    ok('live region announces the empty state', /No locations found/.test(await searchStatus(page).first().innerText()));

    // Server error + retry
    state.failGeo = true;
    await box.fill('Berl');
    await page.getByRole('button', { name: 'Try again' }).waitFor();
    ok('search API error shows message + retry', (await page.locator('main').innerText()).includes('rejected the request') || (await page.locator('main').innerText()).includes('error'));
    state.failGeo = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await options(page).filter({ hasText: 'Berlin' }).first().waitFor();
    ok('retry after a failure succeeds (failures are not cached)', true);

    // Network failure
    state.abortGeo = true;
    await box.fill('Roma');
    await page.getByText('Could not reach the weather service').first().waitFor();
    ok('network failure is explained', true);
    state.abortGeo = false;
  }

  // =====================================================================
  section('4. Units');
  {
    const { page } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const cur = () => page.locator('section[aria-label="Current weather"]').innerText();
    ok('metric: 9° (9.4 °C)', (await cur()).includes('9°'));
    await page.click('button[aria-label="Fahrenheit"]');
    ok('imperial: 9.4 °C → 49°F', (await cur()).includes('49°'), (await cur()).slice(0, 120));
    const main = await page.locator('main').innerText();
    ok('imperial units for wind / precip / pressure / visibility', /mph/.test(main) && /\d in\b/.test(main) && /inHg/.test(main) && /\d mi\b/.test(main));
    await page.reload();
    await page.waitForSelector('h1');
    ok('unit choice persists across reload', (await cur()).includes('49°'));
    await page.click('button[aria-label="Celsius"]');
    ok('back to metric', (await cur()).includes('9°') && /km\/h/.test(await page.locator('main').innerText()));
  }

  // =====================================================================
  section('5. Missing / malformed weather data');
  for (const variant of ['sparse', 'minimal', 'badtimes']) {
    const { page, state } = await newPage();
    state.variant = variant;
    const before = problems.length;
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.waitForTimeout(400);
    const text = await page.locator('main').innerText();
    ok(`[${variant}] renders without crashing`, (await page.locator('h1').count()) === 1 && !/NaN|undefined|Invalid Date/.test(text), text.match(/NaN|undefined|Invalid Date/)?.[0]);
    ok(`[${variant}] shows "—" for missing values`, /—/.test(text));
    ok(`[${variant}] no console errors`, problems.length === before);
    if (variant === 'sparse') {
      ok('[sparse] unknown conditions get a neutral “unavailable” icon, not a made-up cloud', (await page.locator('svg[aria-label="Condition unavailable"]').count()) > 10);
      ok('[sparse] unknown wind direction handled', /Direction unavailable/.test(text));
      ok('[sparse] unreported visibility handled', /Not reported here/.test(text));
      await shot(page, 'sparse-data');
    }
    if (variant === 'minimal') {
      ok('[minimal] explains missing hourly + daily data', /Hourly forecast data isn’t available/.test(text) && /Daily forecast data isn’t available/.test(text));
      ok('[minimal] temperature still shown', /5°/.test(text));
    }
    if (variant === 'badtimes') ok('[badtimes] bad dates become "—" instead of throwing', /—/.test(text));
  }

  // =====================================================================
  section('6. Forecast API failures');
  {
    const { page, state } = await newPage();
    state.failForecast = true;
    await page.goto(APP);
    await page.getByText('Couldn’t load the weather for London').waitFor();
    ok('failed forecast shows an error card with the reason', true);
    ok('no blank screen: search + nav still usable', (await input(page).count()) === 1 && (await page.locator('nav[aria-label=Main] button').count()) >= 3);
    state.failForecast = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await page.waitForSelector('h1');
    ok('Try again recovers', (await h1(page)) === 'London');
    // refresh failure keeps old data (wait out the 0.8 s coalescing window first)
    await page.waitForTimeout(1000);
    state.failForecast = true;
    await page.click('button[aria-label="Refresh weather"]');
    await page.getByText('Refresh failed').waitFor();
    ok('failed refresh keeps the last data and explains why', (await h1(page)) === 'London' && (await page.locator('section[aria-labelledby=hourly-h] li').count()) === 24);
    await shot(page, 'refresh-failed');
  }
  {
    const { page } = await newPage();
    await page.route(/open-meteo\.com/, (r) => r.abort('failed')); // takes precedence over the context mock
    await page.goto(APP);
    await page.getByText('Could not reach the weather service').first().waitFor();
    ok('offline: clear network error', true);
    await shot(page, 'error-offline');
  }
  {
    const { page } = await newPage();
    await page.addInitScript(() => localStorage.setItem('atmosphere.location', JSON.stringify({ id: 'x', name: 'Nowhere', country: 'X', latitude: 200, longitude: 0 })));
    await page.goto(APP);
    ok('stored location with invalid coordinates falls back to the default', await page.waitForSelector('h1').then(async () => (await h1(page)) === 'London'));
  }

  // =====================================================================
  section('7. GPS location and time zone');
  {
    const tokyo = { latitude: 35.6762, longitude: 139.6503 };
    const { page, context, state } = await newPage({ geo: tokyo });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.click('button[aria-label="Use my current location"]');
    await waitCity(page, 'Current location');
    const f = forecasts(state).at(-1);
    ok('GPS coordinates are sent (rounded to 4 dp)', f.lat === '35.6762' && f.lon === '139.6503', JSON.stringify(f));
    const card = await page.locator('section[aria-label="Current weather"]').innerText();
    ok('card shows the location’s IANA zone', card.includes('Asia/Tokyo'));
    const expect = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tokyo', hour: 'numeric', minute: '2-digit' });
    const accept = [0, -60000].map((o) => expect.format(new Date(Date.now() + o)));
    ok('clock shows Tokyo local time', accept.some((t) => card.includes(t)), `${accept.join(' / ')} not in card`);
    await page.waitForTimeout(300);
    ok('“Now” hourly card matches the local hour in Tokyo', (await page.locator('section[aria-labelledby=hourly-h] li').first().innerText()).includes('Now'));
    ok('timezone is remembered on the stored location', JSON.parse(await page.evaluate(() => localStorage.getItem('atmosphere.location'))).timezone === 'Asia/Tokyo');

    // favorites / compare for GPS spots do not alias each other
    await page.click('button[aria-label^="Add Current location to favorites"]');
    await context.setGeolocation({ latitude: 48.8566, longitude: 2.3522 });
    await page.click('button[aria-label="Use my current location"]');
    await page.waitForFunction(() => document.querySelector('section[aria-label="Current weather"]')?.textContent?.includes('Europe/Paris'));
    ok('moving GPS spot gets its own identity (star not pre-filled)', (await page.locator('button[aria-label^="Add Current location to favorites"]').count()) === 1);
    await page.locator('nav[aria-label=Main] button:has-text("Favorites")').first().click();
    await page.getByText('Favorite cities').first().waitFor();
    ok('favorites view labels the saved GPS spot with its time zone', (await page.locator('main').innerText()).includes('Asia/Tokyo'));
    await shot(page, 'favorites-gps');
  }
  {
    const { page } = await newPage({ permissions: [] });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.click('button[aria-label="Use my current location"]');
    await page.locator('[role=alert]').first().waitFor();
    ok('permission denied → helpful message, app still works', /blocked/.test(await page.locator('[role=alert]').first().innerText()) && (await h1(page)) === 'London');
    await page.getByRole('button', { name: 'Dismiss' }).click();
    ok('message can be dismissed', (await page.locator('[role=alert]').count()) === 0);
  }
  {
    const { page } = await newPage({ init: () => Object.defineProperty(navigator, 'geolocation', { value: undefined, configurable: true }) });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.click('button[aria-label="Use my current location"]');
    await page.locator('[role=alert]').first().waitFor();
    ok('no geolocation support → clear message', /does not support/.test(await page.locator('[role=alert]').first().innerText()));
  }
  {
    const { page } = await newPage({ init: () => { navigator.geolocation.getCurrentPosition = (_ok, fail) => fail({ code: 2, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }); } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.click('button[aria-label="Use my current location"]');
    await page.locator('[role=alert]').first().waitFor();
    ok('position unavailable → clear message', /unavailable/.test(await page.locator('[role=alert]').first().innerText()));
  }

  // =====================================================================
  section('8. Favorites');
  {
    const { page } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const side = page.locator('aside[aria-label=Sidebar]');
    await page.click('button[aria-label="Add London to favorites"]');
    ok('star flips to “Remove … from favorites” and is highlighted', (await page.locator('button[aria-label="Remove London from favorites"]').getAttribute('data-active')) === 'true');
    ok('favorite appears in sidebar with live temperature', /London/.test(await side.innerText()) && /\d°/.test(await side.innerText()));
    await input(page).fill('Par');
    await options(page).first().click();
    await waitCity(page, 'Paris');
    await page.click('button[aria-label="Add Paris to favorites"]');
    ok('two favorites listed', (await side.locator('button[aria-label^="Show weather for"]').count()) === 2);
    await page.reload();
    await page.waitForSelector('h1');
    ok('favorites persist after reload', (await side.locator('button[aria-label^="Show weather for"]').count()) === 2);
    await side.locator('button[aria-label="Show weather for London"]').click();
    await waitCity(page, 'London');
    ok('clicking a favorite opens it', true);
    await side.locator('button[aria-label="Remove favorite Paris"]').click();
    ok('remove button deletes one favorite', (await side.locator('button[aria-label^="Show weather for"]').count()) === 1);
    await side.locator('nav button:has-text("Favorites")').click();
    ok('favorites view lists it', (await page.locator('main button[aria-label="Show weather for London"]').count()) === 1);
    await page.locator('main button[aria-label="Remove favorite London"]').click();
    ok('empty favorites state is friendly', await page.getByText('No favorites yet').first().isVisible());
  }

  // =====================================================================
  section('9. Corrupt / hostile localStorage');
  {
    const { page } = await newPage();
    const before = problems.length;
    await page.addInitScript(() => {
      localStorage.setItem('atmosphere.location', '{"id":1}');
      localStorage.setItem('atmosphere.favorites', '[{"x":1}, 5, null, {"id":"a","name":"Ok City","country":"X","latitude":10,"longitude":20}, {"id":"a","name":"Dup","country":"X","latitude":10,"longitude":20}]');
      localStorage.setItem('atmosphere.recents', '"oops"');
      localStorage.setItem('atmosphere.compare', '{"a":1}');
      localStorage.setItem('atmosphere.unit', '"kelvin"');
      localStorage.setItem('atmosphere.theme', '42');
    });
    await page.goto(APP);
    await page.waitForSelector('h1');
    ok('corrupt storage → app still boots on defaults', (await h1(page)) === 'London' && problems.length === before);
    const fav = await page.locator('aside[aria-label=Sidebar] button[aria-label^="Show weather for"]').allInnerTexts();
    ok('only valid, de-duplicated favorites survive', fav.length === 1 && /Ok City/.test(fav[0]), fav.join('|'));
  }
  {
    const { page } = await newPage();
    await page.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
    await page.goto(APP);
    await page.waitForSelector('h1');
    ok('blocked localStorage does not break the app', (await h1(page)) === 'London');
  }

  // =====================================================================
  section('10. Compare');
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.click('button[aria-label="Add London to comparison"]');
    await page.getByText('Compare cities').first().waitFor();
    const add = async (q, label) => {
      await input(page).fill(q);
      await options(page).filter({ hasText: label }).first().waitFor();
      await page.keyboard.press('Enter');
    };
    await add('Par', 'Paris');
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 2);
    ok('two cities compared side by side', (await page.locator('main h3').allInnerTexts()).join() === 'London,Paris');
    await add('Rom', 'Rome');
    await add('Mad', 'Madrid');
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 4);
    ok('four-city maximum reached; search hidden + message shown', (await input(page).count()) === 0 && /maximum of 4/.test(await page.locator('main').innerText()));
    await shot(page, 'compare-4');
    await page.reload();
    await page.locator('nav[aria-label=Main] button:has-text("Compare")').first().click();
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 4);
    ok('comparison persists across reload', true);
    await page.click('button[aria-label="Remove Madrid from comparison"]');
    ok('removing a city frees a slot and brings search back', (await page.locator('main dl').count()) === 3 && (await input(page).count()) === 1);
    ok('values are real per-city data (London 9° vs Paris 20°)', (await page.locator('main').innerText()).includes('9°') && (await page.locator('main').innerText()).includes('20°'));
    await page.click('button[aria-label="Open Paris dashboard"]');
    await waitCity(page, 'Paris');
    ok('opening a compared city switches to its dashboard', true);
    // one failing column
    state.failForecastFor.add(42); // Rome (41.89 rounds to 42)
    await page.locator('nav[aria-label=Main] button:has-text("Compare")').first().click();
    await page.waitForTimeout(300);
    ok('compare view survives (cached columns stay healthy)', (await page.locator('main h3').count()) === 3);
  }
  {
    const { page, state } = await newPage();
    state.failForecastFor.add(49); // Paris (48.85 rounds to 49)
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.click('button[aria-label="Add London to comparison"]');
    await input(page).fill('Par');
    await options(page).first().click();
    await page.locator('main [role=alert]').first().waitFor();
    ok('a failing city shows its own error + retry without breaking the others', /Internal error|error/i.test(await page.locator('main [role=alert]').first().innerText()) && (await page.locator('main dl').count()) === 1);
    state.failForecastFor.clear();
    await page.getByRole('button', { name: 'Retry' }).click();
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 2);
    ok('Retry loads the failed column', true);
  }

  // =====================================================================
  section('11. Responsive layout: 12 screen sizes × every view (overflow, clipping, overlap, navigation)');
  const SIZES = [
    [320, 568, 'small Android'], [360, 640, 'Android'], [390, 844, 'iPhone'], [412, 915, 'large Android'],
    [768, 1024, 'tablet portrait'], [820, 1180, 'iPad Air'], [844, 390, 'phone landscape'], [1024, 768, 'tablet landscape'],
    [1280, 800, 'laptop'], [1440, 900, 'desktop'], [1920, 1080, 'full HD'], [2560, 1440, 'large desktop'],
  ];
  const measure = (page, h) =>
    page.evaluate((vh) => {
      const vw = innerWidth;
      const vis = (e) => e.getBoundingClientRect().width > 0 && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden';
      const off = [...document.querySelectorAll('body *')]
        .filter((e) => vis(e) && !e.closest('.hscroll,.sky,.pointer-events-none,svg') && e.getBoundingClientRect().right > vw + 1)
        .map((e) => `${e.tagName}.${String(e.className).slice(0, 40)}@${Math.round(e.getBoundingClientRect().right)}`);
      // A card whose content is wider than the card itself is being clipped or is about to overflow.
      const clipped = [...document.querySelectorAll('.glass')].filter((e) => vis(e) && getComputedStyle(e).overflowX !== 'hidden' && e.scrollWidth > e.clientWidth + 1).map((e) => `${e.tagName}.${String(e.className).slice(0, 30)} ${e.scrollWidth}>${e.clientWidth}`);
      const shown = (sel) => { const e = document.querySelector(sel); return !!e && vis(e); };
      const nav = [...document.querySelectorAll('nav[aria-label=Main]')].find((n) => getComputedStyle(n).position === 'fixed' && vis(n));
      return { sw: document.documentElement.scrollWidth, bw: document.body.scrollWidth, vw, off: off.slice(0, 4), clipped: clipped.slice(0, 4), sidebar: shown('aside[aria-label=Sidebar]'), right: shown('aside[aria-label="Additional information"]'), bottomNav: !!nav && nav.getBoundingClientRect().bottom > vh - 40 };
    }, h);
  for (const [w, h, label] of SIZES) {
    const tag = `${w}×${h} (${label})`;
    const { page } = await newPage({ width: w, height: h, mobile: w < 1024, init: seedStorage, initArg: { favorites: POP.slice(0, 3), compare: POP } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.waitForTimeout(800);
    let m = await measure(page, h);
    ok(`${tag}: weather view has no horizontal overflow or clipped cards`, m.sw <= m.vw && m.bw <= m.vw && m.off.length === 0 && m.clipped.length === 0, JSON.stringify(m));
    ok(`${tag}: navigation matches the breakpoint`, w >= 1024 ? m.sidebar && !m.bottomNav : !m.sidebar && m.bottomNav, JSON.stringify(m));
    ok(`${tag}: right panel only on wide screens`, m.right === (w >= 1280), JSON.stringify(m));
    if (w >= 1024) {
      const g = await page.evaluate(() => {
        const sb = document.querySelector('aside[aria-label=Sidebar]').getBoundingClientRect();
        const main = document.querySelector('main').getBoundingClientRect();
        const right = document.querySelector('aside[aria-label="Additional information"]');
        const end = right && right.getBoundingClientRect().width > 0 ? right.getBoundingClientRect().right : main.right;
        window.scrollTo(0, 500);
        return { gap: Math.round(main.left - sb.right), left: Math.round(sb.left), right: Math.round(innerWidth - end) };
      });
      ok(`${tag}: sidebar sits right next to the content`, g.gap >= 8 && g.gap <= 32, JSON.stringify(g));
      ok(`${tag}: whole layout is centred`, Math.abs(g.left - g.right) <= 24, JSON.stringify(g));
      await page.waitForTimeout(150);
      ok(`${tag}: sidebar stays pinned while scrolling`, (await page.evaluate(() => Math.round(document.querySelector('aside[aria-label=Sidebar]').getBoundingClientRect().top))) <= 20);
    } else {
      const rows = await page.evaluate(() => { const t = (sel) => Math.round(document.querySelector(sel).getBoundingClientRect().top); return [t('header svg'), t('button[aria-label="Refresh weather"]')]; });
      ok(`${tag}: logo and tools share the first header row`, Math.abs(rows[0] - rows[1]) < 14, rows.join(' vs '));
      const sz = await page.evaluate(() => [...document.querySelectorAll('header button, nav[aria-label=Main] button, main button')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => [b.getAttribute('aria-label') ?? b.textContent.trim().slice(0, 12), Math.round(Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))]).filter(([, s]) => s < 32));
      ok(`${tag}: every button is at least 32px (touch target)`, sz.length === 0, JSON.stringify(sz));
      const fs = await input(page).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      ok(`${tag}: search text ≥ 16px (prevents iOS focus-zoom)`, fs >= 16, String(fs));
      await page.evaluate(() => window.scrollTo(0, 1e6));
      await page.waitForTimeout(120);
      const o = await page.evaluate(() => { const n = [...document.querySelectorAll('nav[aria-label=Main]')].find((x) => getComputedStyle(x).position === 'fixed' && x.getBoundingClientRect().width > 0); return { navTop: n.getBoundingClientRect().top, last: document.querySelector('main').lastElementChild.getBoundingClientRect().bottom }; });
      ok(`${tag}: last card clears the bottom navigation`, o.last <= o.navTop + 1, JSON.stringify(o));
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    // search suggestions must stay on screen
    await input(page).fill('Spr');
    await options(page).first().waitFor();
    const pr = await page.locator('[role=listbox]').evaluate((e) => { const b = e.parentElement.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; });
    ok(`${tag}: search suggestions fit inside the screen`, pr.l >= 0 && pr.r <= w && pr.t >= 0 && pr.b <= h + 1, JSON.stringify(pr));
    await shot(page, `search-${w}x${h}`);
    await page.keyboard.press('Escape');
    await input(page).fill('');
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    await shot(page, `layout-${w}x${h}`);
    // the other views, populated with four favorites / four compared cities
    const goto = (name) => page.locator(`nav[aria-label=Main] button:has-text("${name}") >> visible=true`).click();
    await goto('Favorites');
    await page.waitForSelector('main button[aria-label^="Show weather for"]');
    await page.waitForTimeout(300);
    m = await measure(page, h);
    ok(`${tag}: favorites view fits`, m.sw <= m.vw && m.off.length === 0 && m.clipped.length === 0, JSON.stringify(m));
    await goto('Compare');
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 4);
    m = await measure(page, h);
    ok(`${tag}: comparing four cities fits`, m.sw <= m.vw && m.off.length === 0 && m.clipped.length === 0, JSON.stringify(m));
    await shot(page, `compare4-${w}x${h}`);
    await page.context().close();
  }
  {
    const { page } = await newPage({ width: 390, height: 844, mobile: true });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.click('button[aria-label^="Switch to light"]');
    await page.waitForTimeout(900);
    await shot(page, 'mobile-light');
    ok('light theme toggles', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
  }

  // =====================================================================
  section('12. Several tabs share one saved state');
  {
    const { page: A, context } = await newPage();
    await A.goto(APP);
    await A.waitForSelector('h1');
    const B = await context.newPage();
    await B.goto(APP);
    await B.waitForSelector('h1');
    await B.click('button[aria-label="Add London to favorites"]');
    await A.locator('aside[aria-label=Sidebar] button[aria-label="Show weather for London"]').waitFor();
    ok('a favorite saved in tab B appears in tab A without reloading', true);
    await input(A).fill('Par');
    await options(A).first().click();
    await waitCity(A, 'Paris');
    await A.click('button[aria-label="Add Paris to favorites"]');
    await A.waitForTimeout(250);
    const saved = JSON.parse(await A.evaluate(() => localStorage.getItem('atmosphere.favorites'))).map((f) => f.name);
    ok('tab A adds to the shared list instead of overwriting tab B’s favorite', saved.join() === 'London,Paris', saved.join());
    await B.click('button[aria-label="Fahrenheit"]');
    await A.waitForFunction(() => document.querySelector('button[aria-label="Fahrenheit"]')?.getAttribute('aria-pressed') === 'true');
    ok('unit change in one tab is picked up by the other', true);
    await B.click('button[aria-label^="Switch to light"]');
    await A.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    ok('theme change in one tab is picked up by the other', true);
  }

  // =====================================================================
  section('13. GPS: pending prompt, cancel, late answers, error codes');
  {
    const { page } = await newPage({ init: () => { window.__geo = []; navigator.geolocation.getCurrentPosition = (okCb, errCb) => window.__geo.push({ okCb, errCb }); } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    const btn = page.locator('button[aria-label="Use my current location"]');
    await btn.click();
    const cancel = page.locator('button[aria-label="Cancel finding my location"]');
    await cancel.waitFor();
    ok('while waiting, the same button becomes “Cancel” and stays enabled', await cancel.isEnabled());
    await page.getByText('Still waiting for your location').waitFor({ timeout: 9000 });
    ok('after a few seconds a hint explains the browser may be asking for permission', true);
    await cancel.click();
    await btn.waitFor();
    ok('pressing it again cancels; the button is usable again and the hint is gone', (await btn.isEnabled()) && (await page.getByText('Still waiting for your location').count()) === 0, `enabled=${await btn.isEnabled()} hint=${await page.getByText('Still waiting for your location').count()}`);
    await page.evaluate(() => window.__geo[0].okCb({ coords: { latitude: 35.6762, longitude: 139.6503 } }));
    await page.waitForTimeout(300);
    ok('an answer that arrives after cancelling is ignored', (await h1(page)) === 'London');
    // timeout / unavailable / invalid coordinates
    for (const [code, re, name] of [[3, /took too long/, 'timeout'], [2, /unavailable/, 'position unavailable'], [1, /blocked/, 'permission denied']]) {
      await btn.click();
      await page.evaluate((c) => window.__geo.at(-1).errCb({ code: c, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 }), code);
      await page.locator('[role=alert]').first().waitFor();
      ok(`GPS ${name} → plain-language message`, re.test(await page.locator('[role=alert]').first().innerText()));
      await page.getByRole('button', { name: 'Dismiss' }).click();
    }
    await btn.click();
    await page.evaluate(() => window.__geo.at(-1).okCb({ coords: { latitude: NaN, longitude: 10 } }));
    await page.locator('[role=alert]').first().waitFor();
    ok('GPS returning garbage coordinates is rejected politely', /invalid location/.test(await page.locator('[role=alert]').first().innerText()) && (await h1(page)) === 'London');
    await page.getByRole('button', { name: 'Dismiss' }).click();
    await btn.click();
    await page.evaluate(() => window.__geo.at(-1).okCb({ coords: { latitude: 35.6762, longitude: 139.6503 } }));
    await waitCity(page, 'Current location');
    ok('a good fix after all that still works', true);
  }

  // =====================================================================
  section('14. Offline and recovery');
  {
    const { page, context, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    state.offline = true;
    await context.setOffline(true);
    await page.getByText('You’re offline').waitFor();
    ok('an offline banner appears when the connection drops', true);
    await page.click('button[aria-label="Refresh weather"]');
    await page.getByText('Refresh failed').waitFor();
    ok('refreshing while offline says so and keeps the last data', /offline/i.test(await page.locator('main [role=alert]').first().innerText()) && (await h1(page)) === 'London' && (await page.locator('section[aria-labelledby=hourly-h] li').count()) === 24);
    state.offline = false;
    await context.setOffline(false);
    await page.getByText('Refresh failed').waitFor({ state: 'hidden' });
    ok('it recovers by itself when the connection returns', true);
    ok('…and the offline banner goes away', (await page.getByText('You’re offline').count()) === 0);
  }
  {
    const { page, state } = await newPage();
    state.offline = true;
    await page.goto(APP);
    await page.getByText('Couldn’t load the weather for London').waitFor();
    state.offline = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.locator('section[aria-label="Current weather"]').waitFor();
    ok('a failed first load recovers automatically on reconnect', (await h1(page)) === 'London');
  }

  // =====================================================================
  section('15. Invalid, hostile and rate-limited API responses');
  for (const [name, st, re] of [
    ['HTTP 500', { forecastStatus: 500 }, /error \(500\)/],
    ['HTTP 503', { forecastStatus: 503 }, /error \(503\)/],
    ['HTTP 429 with Retry-After', { forecastStatus: 429, retryAfter: '37' }, /about 37 seconds/],
    ['HTTP 429 without header', { forecastStatus: 429 }, /wait a minute/],
    ['not JSON', { rawForecastBody: 'not json' }, /unreadable/],
    ['empty object', { rawForecastBody: '{}' }, /incomplete/],
    ['JSON null', { rawForecastBody: 'null' }, /incomplete/],
    ['JSON array', { rawForecastBody: '[]' }, /incomplete/],
    ['JSON string', { rawForecastBody: '"x"' }, /incomplete/],
    ['JSON number', { rawForecastBody: '5' }, /incomplete/],
    ['API error object', { rawForecastBody: '{"error":true,"reason":"Latitude must be in range of -90 to 90°."}' }, /Latitude must be/],
  ]) {
    const { page, state } = await newPage({ state: st });
    await page.goto(APP);
    await page.locator('[role=alert]').first().waitFor();
    const text = (await page.locator('[role=alert]').first().innerText()).replace(/\s+/g, ' ');
    ok(`${name}: readable message + Try again (“${text.slice(0, 70)}…”)`, re.test(text) && (await page.getByRole('button', { name: 'Try again' }).count()) === 1);
    await page.waitForTimeout(1200);
    ok(`${name}: no retry storm (1 request)`, forecasts(state).length === 1, String(forecasts(state).length));
    ok(`${name}: page is still usable (search + navigation present)`, (await input(page).count()) === 1 && (await page.locator('nav[aria-label=Main] button >> visible=true').count()) >= 3);
    await page.context().close();
  }
  {
    const { page, state } = await newPage({ state: { rawForecastBody: JSON.stringify({ timezone: 'Europe/London', current: { time: '2026-11-26T10:00', temperature_2m: 4 } }) } });
    const before = problems.length;
    await page.goto(APP);
    await page.waitForSelector('h1');
    ok('a response with only a temperature renders (dashes elsewhere) without errors', /4°/.test(await page.locator('main').innerText()) && problems.length === before && forecasts(state).length === 1);
  }
  {
    const { page, state } = await newPage();
    await page.clock.install();
    state.forecastDelay = 60000;
    await page.goto(APP);
    await page.waitForTimeout(300);
    await page.clock.runFor(16000);
    await page.getByText('took too long to respond').first().waitFor();
    ok('a request that never answers times out with a clear message (15 s)', true);
  }

  // =====================================================================
  section('16. Rapid searches');
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const geo = () => state.log.filter((l) => l.kind === 'geo').length;
    const g0 = geo();
    await input(page).click();
    for (const ch of 'Springfield') {
      await page.keyboard.type(ch);
      await page.waitForTimeout(70);
    }
    await page.waitForTimeout(900);
    ok('typing a whole word quickly sends one request, not eleven', geo() - g0 === 1, String(geo() - g0));
    await input(page).fill('');
    await page.keyboard.press('Escape');
    const g1 = geo();
    for (const q of ['Par', 'Ber', 'Rom']) {
      await input(page).fill(q);
      await page.waitForTimeout(450);
    }
    await options(page).filter({ hasText: 'Rome' }).first().waitFor();
    await page.waitForTimeout(400);
    ok('three quick different searches: only the last answer is shown', (await options(page).allInnerTexts()).join('|').includes('Rome') && (await options(page).count()) === 1);
    ok('…and each distinct query was requested once (3)', geo() - g1 === 3, String(geo() - g1));
    await input(page).fill('Par');
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    ok('Enter pressed before results arrive does nothing', (await h1(page)) === 'London');
    await options(page).first().waitFor();
    await page.keyboard.press('Enter');
    await waitCity(page, 'Paris');
    ok('Enter once results are ready selects the highlighted city', true);
  }

  // =====================================================================
  section('17. Request economy and global refresh');
  {
    const { page, state } = await newPage({ init: seedStorage, initArg: { favorites: POP.slice(0, 3), compare: POP.slice(0, 3) } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.waitForFunction(() => document.querySelectorAll('aside[aria-label=Sidebar] button[aria-label^="Show weather for"]').length === 3);
    await page.waitForTimeout(900);
    ok('initial load: one request per distinct place (London + 3 favorites = 4), though favorites render twice', forecasts(state).length === 4, String(forecasts(state).length));
    await page.waitForTimeout(1000);
    let n = forecasts(state).length;
    await page.click('button[aria-label="Refresh weather"]');
    await page.waitForTimeout(900);
    ok('Refresh refetches every visible place exactly once', forecasts(state).length === n + 4, `${forecasts(state).length - n} new`);
    await page.waitForTimeout(1000);
    n = forecasts(state).length;
    await page.evaluate(() => { const b = document.querySelector('button[aria-label="Refresh weather"]'); b.click(); b.click(); });
    await page.waitForTimeout(900);
    ok('pressing Refresh twice in the same instant is coalesced', forecasts(state).length === n + 4, `${forecasts(state).length - n} new`);
    await page.locator('aside[aria-label=Sidebar] nav button:has-text("Compare")').click();
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 3);
    await page.waitForTimeout(1000);
    n = forecasts(state).length;
    ok('Refresh is enabled on the Compare view', await page.locator('button[aria-label="Refresh weather"]').isEnabled());
    await page.click('button[aria-label="Refresh weather"]');
    await page.waitForTimeout(900);
    ok('Refresh on Compare refetches the compared cities (shared with favorites, so still 4)', forecasts(state).length === n + 4, `${forecasts(state).length - n} new`);
    await page.locator('aside[aria-label=Sidebar] nav button:has-text("Favorites")').click();
    await page.waitForTimeout(300);
    ok('Refresh is enabled on the Favorites view', await page.locator('button[aria-label="Refresh weather"]').isEnabled());
  }

  // =====================================================================
  section('18. Keyboard and screen-reader support');
  {
    const { page } = await newPage({ init: seedStorage, initArg: { favorites: POP.slice(0, 2) } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.keyboard.press('Tab');
    ok('the first Tab stop is a “Skip to weather” link', (await page.evaluate(() => document.activeElement?.textContent?.trim())) === 'Skip to weather');
    await page.keyboard.press('Enter');
    ok('activating it moves focus to the main content', (await page.evaluate(() => document.activeElement?.id)) === 'main');
    ok('focused <main> shows no stray outline', (await page.evaluate(() => getComputedStyle(document.querySelector('main')).outlineStyle)) === 'none');
    ok('a polite live region announces the current weather', /Weather for London: 9°, Light rain/.test(await page.locator('body > div [role=status]').first().innerText()), await page.locator('[role=status]').first().innerText());
    // star: label toggles, no duplicate aria-pressed
    const star = page.locator('button[aria-label="Add London to favorites"]');
    ok('favorite button does not also use aria-pressed (state is in its label)', (await star.getAttribute('aria-pressed')) === null);
    await star.focus();
    await page.keyboard.press('Enter');
    ok('keyboard Enter toggles the favorite and flips the label', (await page.locator('button[aria-label="Remove London from favorites"]').count()) === 1);
    // keyboard focus ring keeps the element’s shape
    const rm = page.locator('aside[aria-label=Sidebar] button[aria-label^="Remove favorite"]').first();
    const before = await rm.evaluate((e) => getComputedStyle(e).borderRadius);
    await rm.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    const after = await rm.evaluate((e) => ({ r: getComputedStyle(e).borderRadius, o: getComputedStyle(e).outlineStyle }));
    ok('keyboard focus does not reshape round buttons and draws a visible outline', after.r === before && after.o === 'solid', `${before} -> ${JSON.stringify(after)}`);
    // hourly scroller
    const hs = page.locator('section[aria-labelledby=hourly-h] ul');
    await hs.focus();
    for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(250);
    ok('hourly forecast can be scrolled from the keyboard', (await hs.getAttribute('tabindex')) === '0' && (await hs.evaluate((e) => e.scrollLeft)) > 0);
    // nav
    const nav = page.locator('aside[aria-label=Sidebar] nav button:has-text("Compare")');
    await nav.focus();
    await page.keyboard.press('Enter');
    ok('navigation buttons work with Enter and mark the current page', (await nav.getAttribute('aria-current')) === 'page');
    await page.locator('aside[aria-label=Sidebar] nav button:has-text("Weather")').click();
    // choosing a city moves focus to the new content
    await input(page).focus();
    await page.keyboard.type('Par');
    await options(page).first().waitFor();
    await page.keyboard.press('Enter');
    await waitCity(page, 'Paris');
    ok('after picking a city by keyboard, focus lands on the new content', (await page.evaluate(() => document.activeElement?.id)) === 'main');
    // landmarks & names
    const names = await page.evaluate(() => ({ main: document.querySelectorAll('main').length, h1: document.querySelectorAll('h1').length, unnamedButtons: [...document.querySelectorAll('button')].filter((b) => !(b.getAttribute('aria-label') || b.textContent.trim() || b.title)).length, unnamedInputs: [...document.querySelectorAll('input')].filter((i) => !i.getAttribute('aria-label')).length, imgsNoLabel: [...document.querySelectorAll('svg[role=img]')].filter((s) => !s.getAttribute('aria-label')).length }));
    ok('one <main>, one <h1>, every button/input/icon has an accessible name', names.main === 1 && names.h1 === 1 && names.unnamedButtons === 0 && names.unnamedInputs === 0 && names.imgsNoLabel === 0, JSON.stringify(names));
    const cm = page.locator('button[aria-label="Add Paris to comparison"]');
    ok('compare button likewise has no aria-pressed', (await cm.getAttribute('aria-pressed')) === null);
  }

  // =====================================================================
  section('19. Weather icons, conditions and the “Now” card');
  {
    const { page } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const labels = await page.locator('section[aria-labelledby=hourly-h] svg[role=img]').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
    const allowed = ['Overcast', 'Light rain', 'Partly cloudy', 'Clear sky', 'Thunderstorm', 'Light snow', 'Fog'];
    ok('24 hourly icons are named after the real condition', labels.length === 24 && labels.every((l) => allowed.includes(l)) && new Set(labels).size >= 3, [...new Set(labels)].join());
    ok('daily icons are decorative (condition is printed beside them)', (await page.locator('section[aria-labelledby=daily-h] svg[role=img]').count()) === 0 && (await page.locator('section[aria-labelledby=daily-h] svg[aria-hidden=true]').count()) >= 7);
    ok('background follows the conditions (rain + daytime)', (await page.locator('[data-sky]').first().getAttribute('data-sky')) === 'rain-day');
    ok('“Now” card agrees with the headline (9° Light rain)', /Now/.test(await page.locator('section[aria-labelledby=hourly-h] li').first().innerText()) && /9°/.test(await page.locator('section[aria-labelledby=hourly-h] li').first().innerText()) && (await page.locator('section[aria-labelledby=hourly-h] li svg').first().getAttribute('aria-label')) === 'Light rain');
  }
  {
    const { page } = await newPage({ state: { variant: 'hourdiff' } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    const now = (await page.locator('section[aria-labelledby=hourly-h] li').first().innerText()).replace(/\s+/g, ' ');
    ok('even when the hourly model value differs (16°, thunder), “Now” shows the live reading', /9°/.test(now) && !/16°/.test(now) && (await page.locator('section[aria-labelledby=hourly-h] li svg').first().getAttribute('aria-label')) === 'Light rain', now);
  }
  {
    const { page } = await newPage({ state: { variant: 'unknowncode' } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    const n = await page.locator('section[aria-labelledby=hourly-h] svg[aria-label="Condition unavailable"]').count();
    ok('an unrecognised weather code gets a neutral “unavailable” icon, never a made-up cloud', n === 24 && (await page.locator('section[aria-label="Current weather"]').innerText()).includes('Unknown'), String(n));
  }

  // =====================================================================
  section('20. Detail tiles: exact values in both unit systems');
  {
    const { page } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const tiles = () => page.locator('section[aria-label="Weather details"]').innerText().then((t) => t.replace(/\s+/g, ' '));
    let t = await tiles();
    for (const piece of ['7°', '81%', '17 km/h', 'From SW (225°)', '24 km', '0.4 mm', 'Today total 0 mm', '1.2', 'Low', '1012 hPa', '88%', '7:28 AM', '4:01 PM', '8h 33m of daylight']) ok(`metric tile shows “${piece}”`, t.includes(piece), t);
    await page.click('button[aria-label="Fahrenheit"]');
    t = await tiles();
    for (const piece of ['45°', '81%', '11 mph', 'From SW (225°)', '15 mi', '0.02 in', 'Today total 0.00 in', '29.87 inHg']) ok(`imperial tile shows “${piece}”`, t.includes(piece), t);
    ok('headline and “Feels like” agree after switching (49° / 45°)', /49°/.test(await page.locator('section[aria-label="Current weather"]').innerText()) && /Feels like 45°/.test(await page.locator('section[aria-label="Current weather"]').innerText()));
  }

  // =====================================================================
  section('21. Saved preferences survive a reload');
  {
    const { page } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.click('button[aria-label="Fahrenheit"]');
    await page.click('button[aria-label^="Switch to light"]');
    await input(page).fill('Par');
    await options(page).first().click();
    await waitCity(page, 'Paris');
    await page.click('button[aria-label="Add Paris to favorites"]');
    await page.click('button[aria-label="Add Paris to comparison"]');
    await page.getByText('Compare cities').first().waitFor();
    await page.locator('aside[aria-label=Sidebar] nav button:has-text("Weather")').click();
    await input(page).fill('Tok');
    await options(page).first().click();
    await waitCity(page, 'Tokyo');
    await page.click('button[aria-label="Add Tokyo to comparison"]');
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 2);
    // duplicate add → friendly notice
    await input(page).fill('Tok');
    await options(page).first().click();
    await page.getByText('Tokyo is already in the comparison.').waitFor();
    ok('adding a city that is already compared explains why nothing happened', (await page.locator('main dl').count()) === 2);
    await page.reload();
    await page.waitForSelector('h1');
    ok('location restored (Tokyo)', (await h1(page)) === 'Tokyo');
    ok('unit restored (°F)', (await page.locator('button[aria-label="Fahrenheit"]').getAttribute('aria-pressed')) === 'true');
    ok('theme restored (light)', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
    ok('favorites restored', (await page.locator('aside[aria-label=Sidebar] button[aria-label="Show weather for Paris"]').count()) === 1);
    await page.locator('aside[aria-label=Sidebar] nav button:has-text("Compare")').click();
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 2);
    ok('comparison restored (Paris + Tokyo)', (await page.locator('main h3').allInnerTexts()).join() === 'Paris,Tokyo');
    await page.locator('aside[aria-label=Sidebar] nav button:has-text("Weather")').click();
    await input(page).focus();
    ok('recent searches restored', (await page.getByText('Recent searches').count()) > 0 && (await options(page).allInnerTexts()).join('|').includes('Tokyo'));
  }

  // =====================================================================
  section('22. Time zones and the local clock');
  {
    const { page } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    await input(page).fill('Del');
    await options(page).first().click();
    await waitCity(page, 'Delhi');
    const card = await page.locator('section[aria-label="Current weather"]').innerText();
    const fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
    const okTimes = [0, -60000].map((o) => fmt.format(new Date(Date.now() + o)));
    ok('half-hour zone (UTC+5:30): clock matches Asia/Kolkata', okTimes.some((t) => card.includes(t)), `${okTimes.join('/')} vs ${card.slice(0, 160)}`);
    ok('“Now” hourly slot is the local hour in Delhi', (await page.locator('section[aria-labelledby=hourly-h] li').first().innerText()).includes('Now'));
  }
  {
    const { page } = await newPage();
    await page.clock.install({ time: new Date('2026-11-26T12:00:30Z') });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.clock.pauseAt(new Date('2026-11-26T12:00:50Z'));
    const read = async () => (await page.locator('section[aria-label="Current weather"] p.tnum.font-semibold').first().innerText()).trim();
    ok('clock at 12:00:50 shows 12:00 PM', (await read()) === '12:00 PM', await read());
    await page.clock.runFor(5000);
    ok('still 12:00 PM at 12:00:55', (await read()) === '12:00 PM');
    await page.clock.runFor(6000);
    ok('flips to 12:01 PM right after the minute changes (12:01:01), not up to 15 s later', (await read()) === '12:01 PM', await read());
  }

  // =====================================================================
  // =====================================================================
  section('23. Final pass: reconnection, Retry-After, unknown codes, combobox state');
  const LONDON_FAV = { id: 'geo-2643743', name: 'London', country: 'United Kingdom', latitude: 51.50853, longitude: -0.12574 };
  const online = (page) => page.evaluate(() => window.dispatchEvent(new Event('online')));
  // 23a. Previously loaded weather that went stale while offline is refreshed on reconnect — exactly once per place.
  {
    const { page, state, context } = await newPage({ init: seedStorage, initArg: { favorites: [LONDON_FAV, POP[0]] } });
    await page.clock.install();
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.waitForFunction(() => document.querySelectorAll('aside[aria-label=Sidebar] button[aria-label^="Show weather for"]').length === 2);
    await page.waitForTimeout(900);
    ok('setup: London is shown twice (main + favorite), Paris once → 2 distinct requests', forecasts(state).length === 2, String(forecasts(state).length));
    // Still fresh (< 1 min): reconnecting must not refetch.
    state.offline = true;
    await context.setOffline(true);
    await page.getByText('You’re offline').waitFor();
    state.offline = false;
    await context.setOffline(false);
    await online(page);
    await page.waitForTimeout(700);
    ok('reconnect with fresh data (< 1 min old) does not refetch', forecasts(state).length === 2, String(forecasts(state).length));
    // Go stale (5 min), drop the connection, come back.
    await page.clock.fastForward(5 * 60 * 1000);
    state.offline = true;
    await context.setOffline(true);
    await page.getByText('You’re offline').waitFor();
    ok('while offline the last good data stays on screen', (await h1(page)) === 'London' && (await page.locator('section[aria-labelledby=hourly-h] li').count()) === 24);
    const before = forecasts(state).length;
    state.offline = false;
    await context.setOffline(false);
    await online(page);
    await online(page); // duplicate event
    await page.waitForTimeout(1200);
    ok('stale data is refreshed on reconnect: one request per place (London+Paris = 2), not per card or per event', forecasts(state).length - before === 2, `${forecasts(state).length - before} new`);
    ok('…and the page is still showing normal data afterwards (no error banner)', (await page.locator('[role=alert]').count()) === 0 && (await page.locator('section[aria-labelledby=hourly-h] li').count()) === 24);
    await page.waitForFunction(() => /Updated just now/.test(document.querySelector('section[aria-label="Current weather"]')?.textContent ?? ''));
    ok('“Updated … ago” resets after the reconnect refresh', true);
  }
  // 23a-2. A slow request is shared: a second `online` event >0.8 s later (outside the coalescing window) must join it.
  {
    const { page, state } = await newPage();
    await page.clock.install();
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.clock.fastForward(5 * 60 * 1000); // make the data stale
    const before = forecasts(state).length;
    state.forecastDelay = 2500;
    await online(page);
    await page.waitForTimeout(1300);
    await online(page); // 1.3 s later, the first request is still in flight
    await page.waitForTimeout(3500);
    ok('a second reconnect event while the first request is still in flight joins it (1 request, not 2)', forecasts(state).length - before === 1, `${forecasts(state).length - before} new`);
    ok('…and the page shows normal data when it completes', (await page.locator('[role=alert]').count()) === 0 && (await h1(page)) === 'London');
  }
  // 23a-3. RACE: the connection returns while the request is still in flight, and that request (started offline) then fails.
  // No further `online` event ever arrives, so without special handling the app would sit on an error.
  {
    const { page, state } = await newPage();
    state.failForecast = true;
    state.forecastDelay = 1500;
    await page.goto(APP);
    await page.waitForTimeout(500);
    await online(page); // fires while the first request is still pending
    await page.waitForTimeout(1300); // …the pending request now answers with an error (at ~1.5 s)
    state.failForecast = false; // the retry (started right after that error) answers after another 1.5 s, successfully
    await page.waitForSelector('h1', { timeout: 8000 });
    ok('race: reconnect event during an in-flight load that then fails → recovers by itself', (await h1(page)) === 'London' && forecasts(state).length === 2, String(forecasts(state).length));
  }
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const geo = () => state.log.filter((l) => l.kind === 'geo').length;
    state.failGeo = true;
    state.geoDelay = 1200;
    await input(page).fill('Par');
    await page.waitForTimeout(600); // debounce fired, request pending
    await online(page);
    await page.waitForTimeout(1300); // pending request fails
    state.failGeo = false;
    await options(page).first().waitFor({ timeout: 8000 });
    ok('race: reconnect event during an in-flight search that then fails → search retried once automatically', (await options(page).allInnerTexts()).join('|').includes('Paris') && geo() === 2, String(geo()));
  }
  // 23b. Failed requests recover on reconnect without duplicates (two cards for one place, two events).
  {
    const { page, state } = await newPage({ init: seedStorage, initArg: { favorites: [LONDON_FAV] } });
    state.offline = true;
    await page.goto(APP);
    await page.getByText('Couldn’t load the weather for London').waitFor();
    await page.waitForTimeout(500);
    const before = forecasts(state).length; // aborted requests are still logged by the mock only if they reach it
    state.offline = false;
    const logged = state.log.length;
    await online(page);
    await online(page);
    await page.locator('section[aria-label="Current weather"]').waitFor();
    await page.waitForTimeout(900);
    ok('failed load recovers on reconnect', (await h1(page)) === 'London');
    ok('…with one request for London even though two cards and two events were involved', state.log.slice(logged).filter((l) => l.kind === 'forecast').length === 1, String(state.log.slice(logged).filter((l) => l.kind === 'forecast').length));
    void before;
  }
  // 23c. A failed city search is retried when the connection returns.
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const geo = () => state.log.filter((l) => l.kind === 'geo').length;
    state.failGeo = true;
    await input(page).fill('Par');
    await page.getByRole('button', { name: 'Try again' }).waitFor();
    const g0 = geo();
    ok('setup: failed search shows an error with Try again', g0 === 1, String(g0));
    state.failGeo = false;
    await online(page);
    await online(page);
    await options(page).first().waitFor();
    await page.waitForTimeout(700);
    ok('reconnect retries the failed search automatically, once (not per event)', geo() - g0 === 1, String(geo() - g0));
    ok('results are for what is typed (Paris) and the error is gone', (await options(page).allInnerTexts()).join('|').includes('Paris') && (await page.getByRole('button', { name: 'Try again' }).count()) === 0);
    ok('screen-reader announcement is updated', /results? available/.test(await searchStatus(page).first().innerText()));
    // keyboard still works on the recovered list
    await input(page).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await waitCity(page, 'Paris');
    ok('after recovery the keyboard (ArrowDown + Enter) selects a city', true);
    ok('a successful search is not repeated on later reconnects', (await (async () => { const n = geo(); await online(page); await page.waitForTimeout(500); return geo() - n; })()) === 0);
  }
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const geo = () => state.log.filter((l) => l.kind === 'geo').length;
    state.failGeo = true;
    await input(page).fill('Par');
    await page.getByRole('button', { name: 'Try again' }).waitFor();
    state.failGeo = false;
    const g0 = geo();
    await input(page).fill('Rom'); // user moves on before the connection returns
    await online(page); // inside the debounce window
    await options(page).filter({ hasText: 'Rome' }).first().waitFor();
    await page.waitForTimeout(500);
    ok('if the text changed, the old failed query is NOT re-requested (only “Rom” is, once)', geo() - g0 === 1, String(geo() - g0));
    ok('only Rome results are shown (no stale Paris)', (await options(page).count()) === 1 && (await options(page).first().innerText()).includes('Rome'));
  }
  {
    // Manual “Try again” still works and the failed search is not cached.
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    state.failGeo = true;
    await input(page).fill('Ber');
    await page.getByRole('button', { name: 'Try again' }).waitFor();
    state.failGeo = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await options(page).first().waitFor();
    ok('manual Try again still works', (await options(page).allInnerTexts()).join('|').includes('Berlin'));
  }
  // 23d. Retry-After in both formats, plus junk.
  for (const [name, header, re] of [
    ['numeric seconds', '42', /about 42 seconds\./],
    ['numeric minutes', '300', /about 5 minutes\./],
    ['HTTP-date (+45 s)', () => new Date(Date.now() + 45000).toUTCString(), /about (4[0-5]) seconds\./],
    ['HTTP-date (+10 min)', () => new Date(Date.now() + 600000).toUTCString(), /about (9|10) minutes\./],
    ['HTTP-date RFC 850 (+45 s)', () => { const d = new Date(Date.now() + 45000); const D = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.getUTCDay()]; return `${D}, ${pad(d.getUTCDate())}-${d.toUTCString().split(' ')[2]}-${String(d.getUTCFullYear()).slice(2)} ${d.toUTCString().slice(17, 25)} GMT`; }, /about (4[0-5]) seconds\./],
    ['HTTP-date asctime (+45 s, GMT not local)', () => { const d = new Date(Date.now() + 45000); const [wd, dd, mon, yr, t] = d.toUTCString().replace(',', '').split(' '); return `${wd} ${mon} ${String(Number(dd)).padStart(2, ' ')} ${t} ${yr}`; }, /about (4[0-5]) seconds\./],
    ['HTTP-date in the past', () => new Date(Date.now() - 60000).toUTCString(), /wait a minute/],
    ['garbage', 'soon-ish', /wait a minute/],
    ['negative', '-30', /wait a minute/],
    ['absurdly large', '99999999', /wait a minute/],
    ['empty', '', /wait a minute/],
  ]) {
    const { page } = await newPage({ state: { forecastStatus: 429, retryAfter: typeof header === 'function' ? header() : header } });
    await page.goto(APP);
    await page.locator('[role=alert]').first().waitFor();
    const text = (await page.locator('[role=alert]').first().innerText()).replace(/\s+/g, ' ');
    ok(`Retry-After ${name}: “${text.replace(/Couldn’t load the weather for London /, '').slice(0, 75)}”`, re.test(text) && !/NaN|undefined|Infinity/.test(text));
    await page.context().close();
  }
  // 23e. Unknown weather codes.
  for (const [variant, code] of [['unknowncode', 4], ['code100', 100], ['code97', 97]]) {
    const { page } = await newPage({ state: { variant } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    const cur = await page.locator('section[aria-label="Current weather"]').innerText();
    ok(`code ${code}: labelled “Unknown”, not “Thunderstorm”`, /Unknown/.test(cur) && !/Thunder/i.test(cur) && !/Thunder/i.test(await page.locator('main').innerText()));
    ok(`code ${code}: neutral background, not the thunder one`, (await page.locator('[data-sky]').first().getAttribute('data-sky')) === 'cloudy-day', await page.locator('[data-sky]').first().getAttribute('data-sky'));
    ok(`code ${code}: the existing “Condition unavailable” icon is used everywhere`, (await page.locator('section[aria-labelledby=hourly-h] svg[aria-label="Condition unavailable"]').count()) === 24 && (await page.locator('svg[aria-label="Thunderstorm"]').count()) === 0);
    await page.context().close();
  }
  {
    const { page } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    ok('known codes still render normally (Light rain, rain background)', (await page.locator('[data-sky]').first().getAttribute('data-sky')) === 'rain-day' && (await page.locator('section[aria-labelledby=hourly-h] svg[aria-label="Light rain"]').count()) >= 1);
  }
  // 23f. Combobox state reflects the real popup.
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const cb = input(page);
    const exp = () => cb.getAttribute('aria-expanded');
    await page.evaluate(() => localStorage.setItem('atmosphere.recents', '[]'));
    await page.reload();
    await page.waitForSelector('h1');
    await cb.focus();
    ok('focused with no query and no recents → the “Enter a city name” prompt is the popup → aria-expanded=true, no listbox', (await exp()) === 'true' && (await page.locator('[role=listbox]').count()) === 0 && (await cb.getAttribute('aria-controls')) === null);
    await cb.fill('Z');
    ok('one character → popup shows a “keep typing” hint → aria-expanded=true, no listbox yet', (await exp()) === 'true' && (await cb.getAttribute('aria-controls')) === null);
    await cb.fill('Lond'); // mock delays "lond" by 1.5 s → we can observe the loading state
    await page.locator('input[role=combobox][aria-busy=true]').waitFor();
    ok('while loading: popup (skeleton) is visible → aria-expanded=true', (await exp()) === 'true');
    ok('while loading: no listbox, so no dangling aria-controls / activedescendant', (await page.locator('[role=listbox]').count()) === 0 && (await cb.getAttribute('aria-controls')) === null && (await cb.getAttribute('aria-activedescendant')) === null);
    ok('while loading: aria-busy=true and the live region says “Searching…”', (await cb.getAttribute('aria-busy')) === 'true' && /Searching/.test(await searchStatus(page).first().innerText()));
    await options(page).first().waitFor({ timeout: 8000 });
    ok('results shown: aria-expanded=true, aria-controls → the listbox, activedescendant → first option', (await exp()) === 'true' && (await cb.getAttribute('aria-controls')) === (await page.locator('[role=listbox]').getAttribute('id')) && (await cb.getAttribute('aria-activedescendant')) === (await options(page).first().getAttribute('id')) && (await cb.getAttribute('aria-busy')) === 'false');
    await page.keyboard.press('Escape');
    ok('Escape closes the popup → aria-expanded=false', (await exp()) === 'false' && (await page.locator('[role=listbox]').count()) === 0);
    await page.keyboard.press('ArrowDown');
    ok('ArrowDown reopens it → aria-expanded=true', (await exp()) === 'true');
    await page.keyboard.press('Tab');
    ok('Tab closes it → aria-expanded=false', (await exp()) === 'false');
    await cb.fill('qqxxyy');
    await cb.focus();
    await page.locator('p:has-text("No locations found")').waitFor();
    ok('empty result panel is visible → aria-expanded=true', (await exp()) === 'true' && /No locations found/.test(await searchStatus(page).first().innerText()));
    state.failGeo = true;
    await cb.fill('Madr');
    await page.getByRole('button', { name: 'Try again' }).waitFor();
    ok('error panel is visible → aria-expanded=true and the error is announced', (await exp()) === 'true' && (await searchStatus(page).first().innerText()).length > 5);
    await page.mouse.click(5, 5); // click outside
    ok('clicking outside closes it → aria-expanded=false', (await exp()) === 'false');
    await cb.fill('');
    await cb.blur();
    ok('collapsed + empty input → aria-expanded=false', (await exp()) === 'false');
  }
  {
    // With recents the popup opens on focus and aria-expanded follows.
    const { page } = await newPage({ init: seedStorage, initArg: { recents: POP.slice(0, 2) } });
    await page.goto(APP);
    await page.waitForSelector('h1');
    ok('recents exist, not focused → false', (await input(page).getAttribute('aria-expanded')) === 'false');
    await input(page).focus();
    ok('focused with recents → true, listbox of 2 recent searches', (await input(page).getAttribute('aria-expanded')) === 'true' && (await options(page).count()) === 2);
  }

  // =====================================================================
  section('24. Search input validation (symbols, numbers, postal codes, whitespace)');
  {
    const { page, state } = await newPage();
    await page.goto(APP);
    await page.waitForSelector('h1');
    const geo = () => state.log.filter((l) => l.kind === 'geo');
    const cb = input(page);
    const panelText = async () => (await page.locator('[role=combobox] ~ *, div.relative:has(> div > input[role=combobox]) > div.pop-in').allInnerTexts()).join(' ').replace(/\s+/g, ' ');
    const popup = () => page.locator('div.relative:has(> div > input[role=combobox]) > div.pop-in');
    await page.evaluate(() => localStorage.setItem('atmosphere.recents', '[]'));
    await page.reload();
    await page.waitForSelector('h1');
    // empty / whitespace
    await cb.focus();
    await popup().waitFor();
    ok('empty input asks for a city name', /enter a city name/i.test(await popup().innerText()) && geo().length === 0);
    await cb.fill('     ');
    await page.waitForTimeout(600);
    ok('whitespace-only input is treated as empty (same message, no request)', /enter a city name/i.test(await popup().innerText()) && geo().length === 0);
    // symbols only
    for (const sym of ['///,,,', '@@@@', '!!!', '---', '...', '#$%^&*', '( )', '“”']) {
      await cb.fill(sym);
      await page.waitForTimeout(600);
      const t = await popup().innerText();
      ok(`symbols “${sym}” → “Please enter a valid city name.”, no request, no results`, /Please enter a valid city name\./.test(t) && (await options(page).count()) === 0 && geo().length === 0, t.slice(0, 80));
      ok(`symbols “${sym}” → message is announced to screen readers`, /valid city name/.test(await searchStatus(page).first().innerText()));
    }
    // numbers
    await cb.fill('12');
    await page.waitForTimeout(600);
    ok('1–2 digits → invalid-number message, no request', /city name, or a postal code/i.test(await popup().innerText()) && geo().length === 0);
    await cb.fill('12345678901234');
    await page.waitForTimeout(600);
    ok('implausibly long number → invalid-number message, no request', /postal code/i.test(await popup().innerText()) && geo().length === 0);
    for (const n of ['987655', '65545']) {
      await cb.fill(n);
      await page.locator('p:has-text("No locations found")').waitFor();
      ok(`${n}: treated as a postal code; clear “No locations found” (no unrelated cities)`, (await options(page).count()) === 0 && /postal code/.test(await popup().innerText()));
    }
    ok('987655 and 65545 each caused exactly one (postal) request', geo().length === 2 && geo().every((g) => /^\d+$/.test(g.name)), JSON.stringify(geo().map((g) => g.name)));
    // 91786 is a real ZIP: the matching place stays, the unrelated one is dropped
    await cb.fill('91786');
    await options(page).first().waitFor();
    const opts = await options(page).allInnerTexts();
    ok('91786: only the place that really has that postal code (Upland) is suggested', opts.length === 1 && opts[0].includes('Upland') && !opts.join().includes('Great Belt'), opts.join(' | '));
    ok('…with a postal-code count in the announcement', /1 result available/.test(await searchStatus(page).first().innerText()));
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await waitCity(page, 'Upland');
    ok('…and it can be chosen with the keyboard', true);
    // normal names keep working (spaces, hyphen, apostrophe, accents, punctuation)
    const before = geo().length;
    for (const [q, want, sent] of [
      ['Lahore', 'Lahore', 'lahore'], ['  London ', 'Londo', 'london'], ['New York', 'New York', 'new york'], ['Tokyo', 'Tokyo', 'tokyo'],
      ['São Paulo', 'São Paulo', 'são paulo'], ['Saint-Étienne', 'Saint-Étienne', 'saint-étienne'], ["Xi'an", "Xi'an", "xi'an"], ['St. John’s', "St. John's", 'st. john’s'],
      ['New   York!!!', 'New York', 'new york'], ['///Tokyo', 'Tokyo', 'tokyo'],
    ]) {
      await cb.fill(q);
      await page.waitForTimeout(150);
      const r = await options(page).filter({ hasText: want.split(' ')[0] }).first().waitFor({ timeout: 6000 }).then(() => true).catch(() => false);
      ok(`“${q}” still searches normally (→ ${want})`, r && (await options(page).allInnerTexts()).join('|').includes(want.replace('’', "'")), (await options(page).allInnerTexts()).join('|'));
    }
    ok('typing symbols around a name sends only the cleaned name (no “!!!” or “///” in requests)', geo().slice(before).every((g) => !/[!\/]/.test(g.name)), JSON.stringify(geo().slice(before).map((g) => g.name)));
    // symbols after a good search: stale results must disappear
    await cb.fill('London');
    await options(page).first().waitFor();
    await cb.fill('@@@@');
    await page.waitForTimeout(200);
    ok('switching from a good query to symbols removes the old suggestions immediately', (await options(page).count()) === 0 && /valid city name/.test(await popup().innerText()));
    // combobox state with the new panels
    ok('aria-expanded is true while the validation message is shown', (await cb.getAttribute('aria-expanded')) === 'true' && (await cb.getAttribute('aria-controls')) === null);
    void panelText;
    await page.context().close();
  }
  // The same validation applies to the Compare page search (it is the same component).
  {
    const { page, state } = await newPage({ width: 390, height: 844, mobile: true });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.locator('nav[aria-label=Main] button:has-text("Compare") >> visible=true').click();
    await input(page).fill('@@@@');
    await page.waitForTimeout(600);
    ok('mobile + Compare page: symbols are rejected with the same message and no request', (await page.getByText('Please enter a valid city name.').count()) >= 1 && state.log.filter((l) => l.kind === 'geo').length === 0);
    await input(page).fill('987655');
    await page.locator('p:has-text("No locations found")').waitFor();
    ok('mobile + Compare page: unknown postal code → “No locations found”', true);
    await page.context().close();
  }

  // =====================================================================
  section('25. Compare page: suggestions must not be covered by the empty-state card');
  for (const [w, h, label] of [[1440, 900, 'desktop'], [1024, 768, 'tablet landscape'], [768, 1024, 'tablet'], [390, 844, 'mobile'], [320, 568, 'small phone']]) {
    const { page } = await newPage({ width: w, height: h, mobile: w < 1024 });
    await page.goto(APP);
    await page.waitForSelector('h1');
    await page.locator('nav[aria-label=Main] button:has-text("Compare") >> visible=true').click();
    await page.getByText('Nothing to compare yet').waitFor();
    ok(`${label}: empty state is visible when nothing is searched or added`, await page.getByText('Nothing to compare yet').isVisible());
    await input(page).fill('Lah');
    await options(page).first().waitFor();
    await page.waitForTimeout(700); // let entry animations finish
    // Hit-test the centre of every option (and the popup's bottom edge): the element on top must belong to the popup.
    const hit = await page.evaluate(() => {
      const pop = document.querySelector('[role=listbox]').closest('.pop-in');
      const probes = [...document.querySelectorAll('[role=option]')].map((o) => o.getBoundingClientRect());
      const box = pop.getBoundingClientRect();
      probes.push({ left: box.left, top: box.bottom - 6, width: box.width, height: 4 }); // near the very bottom edge
      const bad = probes.filter((r) => { const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !e || !pop.contains(e); }).length;
      const empty = [...document.querySelectorAll('p')].find((p) => /Nothing to compare yet/.test(p.textContent))?.getBoundingClientRect();
      return { bad, probes: probes.length, overlapsEmpty: !!empty && box.bottom > empty.top && box.top < empty.bottom, bottom: Math.round(box.bottom), vh: innerHeight };
    });
    ok(`${label}: every suggestion is on top (hit-test) and can be reached`, hit.bad === 0 && hit.probes >= 2, JSON.stringify(hit));
    await options(page).first().click({ force: true }); // coordinate click (skips Playwright's stability wait, which starves under load); the result below proves it hit the option, not the card on top
    await page.getByText('Nothing to compare yet').waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 1);
    ok(`${label}: choosing Lahore adds it and the empty state disappears`, (await page.locator('main h3').allInnerTexts()).join() === 'Lahore');
    // second search while a city is present
    await input(page).fill('Ber');
    await options(page).first().waitFor();
    await page.waitForTimeout(500);
    const hit2 = await page.evaluate(() => { const pop = document.querySelector('[role=listbox]').closest('.pop-in'); return [...document.querySelectorAll('[role=option]')].filter((o) => { const r = o.getBoundingClientRect(); const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !e || !pop.contains(e); }).length; });
    ok(`${label}: second search is also fully on top of the Lahore card`, hit2 === 0, String(hit2));
    await options(page).first().click({ force: true });
    await page.waitForFunction(() => document.querySelectorAll('main dl').length === 2);
    // remove everything → empty state returns
    for (const name of ['Lahore', 'Berlin']) await page.locator(`button[aria-label="Remove ${name} from comparison"]`).click();
    await page.getByText('Nothing to compare yet').waitFor();
    ok(`${label}: removing every city brings the empty state back`, (await page.locator('main dl').count()) === 0);
    await shot(page, `compare-suggestions-${w}x${h}`);
    await page.context().close();
  }

  // =====================================================================
  section('26. Console health');
  ok('no console errors or uncaught exceptions during the whole run', problems.length === 0, problems.slice(0, 5).join(' | '));
} catch (err) {
  ok('test run completed without a harness error', false, err?.stack ?? String(err));
} finally {
  await browser.close();
  server.close();
}

const failed = results.filter((r) => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? ` — ${failed.length} FAILED` : ''}`);
process.exit(failed.length ? 1 : 0);
