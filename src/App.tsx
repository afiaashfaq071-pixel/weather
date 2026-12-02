import { useCallback, useEffect, useRef, useState } from 'react';
import { refreshAll } from './api/refreshBus';
import { reverseGeocode } from './api/reverseGeocoding';
import { CompareView, MAX_COMPARE } from './components/CompareView';
import { CurrentWeather } from './components/CurrentWeather';
import { DailyForecast } from './components/DailyForecast';
import { DetailsGrid } from './components/DetailsGrid';
import { FavoritesView } from './components/FavoritesView';
import { HourlyForecast } from './components/HourlyForecast';
import { Icon } from './components/Icon';
import { RightPanel } from './components/RightPanel';
import { SearchBox } from './components/SearchBox';
import { WeatherSkeleton } from './components/Skeletons';
import { BottomNav, Logo, Sidebar } from './components/Sidebar';
import { Toolbar } from './components/Toolbar';
import { useForecast } from './hooks/useForecast';
import { useGeolocation } from './hooks/useGeolocation';
import { useLocalStorage } from './hooks/useLocalStorage';
import { useOnline } from './hooks/useOnline';
import type { Location, Theme, Unit, View } from './types';
import { temp } from './utils/format';
import { parseLocation, parseLocationList, parseTheme, parseUnit } from './utils/guards';
import { labelFromCode, skyKey } from './utils/weather';

// Only a starting search target (coordinates of London);
// all weather values come from the API.
const DEFAULT_LOCATION: Location = {
  id: 'geo-2643743',
  name: 'London',
  country: 'United Kingdom',
  admin1: 'England',
  latitude: 51.50853,
  longitude: -0.12574,
  timezone: 'Europe/London',
};

const MAX_RECENTS = 6;
const BASE_TITLE = 'Atmosphere – Worldwide Weather';

/** A dismissible/informational banner used for geolocation and refresh problems. */
function Notice({
  tone = 'warn',
  children,
  onDismiss,
}: {
  tone?: 'warn' | 'info';
  children: string;
  onDismiss?: () => void;
}) {
  return (
    <div
      role={tone === 'warn' ? 'alert' : 'status'}
      className="glass flex items-start gap-3 p-4 text-sm"
    >
      <Icon
        name="alert"
        size={18}
        className={`mt-0.5 shrink-0 ${
          tone === 'warn' ? 'text-amber-400' : 'text-sky'
        }`}
      />

      <p className="flex-1">{children}</p>

      {onDismiss && (
        <button
          type="button"
          aria-label="Dismiss"
          className="-m-2 flex h-9 w-9 shrink-0 items-center justify-center text-muted hover:text-fg"
          onClick={onDismiss}
        >
          <Icon name="x" size={16} />
        </button>
      )}
    </div>
  );
}

export function App() {
  const [unit, setUnit] = useLocalStorage<Unit>(
    'atmosphere.unit',
    'metric',
    parseUnit,
  );

  const [theme, setTheme] = useLocalStorage<Theme>(
    'atmosphere.theme',
    'dark',
    parseTheme,
  );

  const [location, setLocation] = useLocalStorage<Location>(
    'atmosphere.location',
    DEFAULT_LOCATION,
    parseLocation,
  );

  const [favorites, setFavorites] = useLocalStorage<Location[]>(
    'atmosphere.favorites',
    [],
    parseLocationList,
  );

  const [recents, setRecents] = useLocalStorage<Location[]>(
    'atmosphere.recents',
    [],
    (v) => parseLocationList(v)?.slice(0, MAX_RECENTS),
  );

  const [compare, setCompare] = useLocalStorage<Location[]>(
    'atmosphere.compare',
    [],
    (v) => parseLocationList(v)?.slice(0, MAX_COMPARE),
  );

  const [view, setView] = useState<View>('weather');

  const mainRef = useRef<HTMLElement>(null);

  const online = useOnline();

  const {
    data,
    loading,
    refreshing,
    error,
    refresh,
  } = useForecast(location);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;

    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        'content',
        theme === 'dark' ? '#0B1220' : '#E6F1FB',
      );
  }, [theme]);

  // Keep the tab title useful.
  const headline = data
    ? `${temp(data.current.temp, unit)} ${location.name}`
    : null;

  useEffect(() => {
    document.title = headline
      ? `${headline} – Atmosphere`
      : BASE_TITLE;
  }, [headline]);

  // Keep the timezone returned by the weather API.
  const dataTz = data?.timezone;

  useEffect(() => {
    if (
      location.isCurrent &&
      dataTz &&
      location.timezone !== dataTz
    ) {
      setLocation({
        ...location,
        timezone: dataTz,
      });
    }
  }, [location, dataTz, setLocation]);

  // Reverse geocode the current GPS coordinates to find a nearby locality.
  // The original GPS coordinates remain unchanged for weather requests.
  useEffect(() => {
    if (!location.isCurrent) {
      return;
    }

    let active = true;

    const currentId = location.id;

    async function detectPlace() {
      const place = await reverseGeocode(
        location.latitude,
        location.longitude,
      );

      // Ignore results after cleanup or if no usable place was returned.
      if (!active || !place) {
        return;
      }

      setLocation((current) => {
        // Prevent an older request from changing a newer location.
        if (
          current.id !== currentId ||
          !current.isCurrent
        ) {
          return current;
        }

        // Avoid unnecessary localStorage updates.
        if (
          current.name === place.name &&
          current.admin1 === (place.admin1 || '') &&
          current.country === (place.country || '')
        ) {
          return current;
        }

        return {
          ...current,
          name: place.name,
          admin1: place.admin1 || '',
          country: place.country || '',
        };
      });
    }

    void detectPlace();

    return () => {
      active = false;
    };
  }, [
    location.id,
    location.isCurrent,
    location.latitude,
    location.longitude,
    setLocation,
  ]);

  const open = useCallback(
    (loc: Location, remember = false) => {
      setLocation(loc);

      setView('weather');

      if (remember) {
        setRecents((r) =>
          [
            loc,
            ...r.filter((x) => x.id !== loc.id),
          ].slice(0, MAX_RECENTS),
        );
      }

      // Move keyboard / screen-reader focus to the new content.
      mainRef.current?.focus({ preventScroll: true });

      window.scrollTo({
        top: 0,
        behavior: 'smooth',
      });
    },
    [setLocation, setRecents],
  );

  const geo = useGeolocation(
    useCallback(
      ({ latitude, longitude }) => {
        // The ID includes the position, so different GPS spots
        // never alias each other in favorites or comparisons.
        open({
          id: `gps-${latitude}_${longitude}`,
          name: 'Current location',
          country: '',
          latitude,
          longitude,
          isCurrent: true,
        });
      },
      [open],
    ),
  );

  const isFav = favorites.some(
    (f) => f.id === location.id,
  );

  const toggleFav = (loc: Location) =>
    setFavorites((f) =>
      f.some((x) => x.id === loc.id)
        ? f.filter((x) => x.id !== loc.id)
        : [...f, loc],
    );

  const removeFav = (id: string) =>
    setFavorites((f) =>
      f.filter((x) => x.id !== id),
    );

  const addCompare = (loc: Location) =>
    setCompare((c) =>
      c.some((x) => x.id === loc.id) ||
      c.length >= MAX_COMPARE
        ? c
        : [...c, loc],
    );

  const inCompare = compare.some(
    (c) => c.id === location.id,
  );

  const clearRecents = () => setRecents([]);

  const sky = data
    ? skyKey(data.current.code, data.current.isDay)
    : 'clear-day';

  // Polite screen-reader announcement whenever the shown city / data changes.
  const announcement = data
    ? `Weather for ${location.name}: ${temp(
        data.current.temp,
        unit,
      )}, ${labelFromCode(data.current.code)}.`
    : loading
      ? `Loading weather for ${location.name}…`
      : error
        ? `Could not load weather for ${location.name}.`
        : '';

  return (
    <div data-sky={sky} className="relative min-h-dvh">
      <a href="#main" className="skip-link">
        Skip to weather
      </a>

      <div className="sky" aria-hidden="true" />

      <div
        role="status"
        aria-live="polite"
        className="sr-only"
      >
        {announcement}
      </div>

      <div className="relative z-10 mx-auto flex max-w-[1760px] items-start gap-6 px-4 pb-28 pt-4 lg:pb-4">
        <Sidebar
          view={view}
          onView={setView}
          favorites={favorites}
          current={location}
          unit={unit}
          onOpen={(l) => open(l)}
          onRemoveFavorite={removeFav}
        />

        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="min-w-0 flex-1 space-y-4"
        >
          <div className="space-y-3">
            {/* One header for every screen size. */}
            <header className="flex flex-wrap items-center gap-3 lg:flex-nowrap">
              <div className="lg:hidden">
                <Logo />
              </div>

              <div className="ml-auto lg:order-3">
                <Toolbar
                  unit={unit}
                  onUnit={setUnit}
                  theme={theme}
                  onTheme={setTheme}
                  onLocate={geo.locate}
                  locating={geo.busy}
                  onRefresh={refreshAll}
                  refreshDisabled={
                    view === 'weather' &&
                    (loading || refreshing)
                  }
                  refreshing={refreshing}
                />
              </div>

              {view !== 'compare' && (
                <SearchBox
                  className="order-last w-full min-w-0 lg:order-2 lg:w-auto lg:flex-1"
                  onSelect={(l) => open(l, true)}
                  recents={recents}
                  onClearRecents={clearRecents}
                />
              )}
            </header>

            {!online && (
              <Notice tone="info">
                You’re offline. What you see may be out of date —
                it will refresh automatically when you reconnect.
              </Notice>
            )}

            {geo.slow && (
              <Notice tone="info">
                Still waiting for your location. Your browser may
                be asking for permission — allow it there, or press
                the location button again to cancel.
              </Notice>
            )}

            {geo.error && (
              <Notice onDismiss={geo.clearError}>
                {geo.error}
              </Notice>
            )}
          </div>

          {view === 'weather' && (
            <>
              {loading && <WeatherSkeleton />}

              {!loading && error && !data && (
                <div
                  role="alert"
                  className="glass flex flex-col items-center gap-3 p-10 text-center"
                >
                  <Icon
                    name="alert"
                    size={36}
                    className="text-amber-400"
                  />

                  <p className="text-lg font-semibold">
                    Couldn’t load the weather for {location.name}
                  </p>

                  <p className="max-w-md text-sm text-muted">
                    {error}
                  </p>

                  <button
                    type="button"
                    className="btn"
                    onClick={refresh}
                  >
                    <Icon name="refresh" size={16} />
                    Try again
                  </button>
                </div>
              )}

              {data && (
                <div
                  className={`space-y-4 transition-opacity ${
                    refreshing ? 'opacity-70' : ''
                  }`}
                  aria-busy={refreshing}
                >
                  {error && (
                    <Notice>
                      {`Refresh failed: ${error} Showing the last loaded data.`}
                    </Notice>
                  )}

                  <CurrentWeather
                    location={location}
                    data={data}
                    unit={unit}
                    isFavorite={isFav}
                    inCompare={inCompare}
                    onToggleFavorite={() =>
                      toggleFav(location)
                    }
                    onAddCompare={() => {
                      addCompare(location);
                      setView('compare');
                    }}
                  />

                  <HourlyForecast
                    data={data}
                    unit={unit}
                  />

                  <div className="grid min-w-0 gap-4 2xl:grid-cols-2">
                    <DailyForecast
                      data={data}
                      unit={unit}
                    />

                    <DetailsGrid
                      data={data}
                      unit={unit}
                    />
                  </div>
                </div>
              )}
            </>
          )}

          {view === 'favorites' && (
            <FavoritesView
              favorites={favorites}
              unit={unit}
              onOpen={(l) => open(l)}
              onRemove={removeFav}
              onBrowse={() => setView('weather')}
            />
          )}

          {view === 'compare' && (
            <CompareView
              cities={compare}
              unit={unit}
              recents={recents}
              onClearRecents={clearRecents}
              onAdd={addCompare}
              onRemove={(id) =>
                setCompare((c) =>
                  c.filter((x) => x.id !== id),
                )
              }
              onOpen={(l) => open(l)}
            />
          )}
        </main>

        {view === 'weather' && (
          <RightPanel
            favorites={favorites}
            recents={recents}
            data={data}
            unit={unit}
            current={location}
            onOpen={(l) => open(l)}
            onRemoveFavorite={removeFav}
          />
        )}
      </div>

      <BottomNav
        view={view}
        onView={setView}
      />
    </div>
  );
}