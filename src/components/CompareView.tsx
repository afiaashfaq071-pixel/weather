import { useState } from 'react';
import { useForecast } from '../hooks/useForecast';
import type { Location, Unit } from '../types';
import { compass, percent, placeLabel, speed, temp } from '../utils/format';
import { cssVars } from '../utils/style';
import { labelFromCode } from '../utils/weather';
import { Icon } from './Icon';
import { SearchBox } from './SearchBox';
import { WeatherIcon } from './WeatherIcon';

export const MAX_COMPARE = 4;

interface Props {
  cities: Location[];
  unit: Unit;
  recents: Location[];
  onClearRecents: () => void;
  onAdd: (l: Location) => void;
  onRemove: (id: string) => void;
  onOpen: (l: Location) => void;
}

function Column({ loc, unit, onRemove, onOpen, i }: { loc: Location; unit: Unit; onRemove: () => void; onOpen: () => void; i: number }) {
  const { data, loading, error, refresh } = useForecast(loc);
  const c = data?.current;
  const d = data?.daily[0];
  const dir = compass(c?.windDir ?? null);
  const wind = speed(c?.windSpeed ?? null, unit);
  const rows: [string, string][] = [
    ['High / Low', `${temp(d?.max ?? null, unit)} / ${temp(d?.min ?? null, unit)}`],
    ['Feels like', temp(c?.feels ?? null, unit)],
    ['Humidity', percent(c?.humidity ?? null)],
    ['Wind', dir === '—' || wind === '—' ? wind : `${wind} ${dir}`],
    ['Rain chance', percent(d?.pop ?? null)],
  ];
  return (
    <div className="glass reveal flex min-w-0 flex-col p-5" style={cssVars({ '--i': i })}>
      <div className="flex items-start justify-between gap-2">
        <button type="button" onClick={onOpen} className="min-w-0 text-left hover:underline" aria-label={`Open ${loc.name} dashboard`}>
          <h3 className="truncate text-lg font-semibold">{loc.name}</h3>
          <p className="truncate text-xs text-muted">{placeLabel(loc, data?.timezone) || ' '}</p>
        </button>
        <button type="button" className="btn !min-h-9 !min-w-9 !px-0" onClick={onRemove} aria-label={`Remove ${loc.name} from comparison`}>
          <Icon name="x" size={16} />
        </button>
      </div>
      {loading && (
        <div className="mt-4 space-y-3" role="status" aria-label={`Loading weather for ${loc.name}`}>
          <div className="skeleton h-16" />
          <div className="skeleton h-28" />
        </div>
      )}
      {error && (
        <div className="mt-4 text-sm" role="alert">
          <p className="flex items-start gap-2 text-muted">
            <Icon name="alert" size={16} className="mt-0.5 shrink-0 text-amber-400" />
            {error}
          </p>
          <button type="button" className="btn mt-3" onClick={refresh}>
            Retry
          </button>
        </div>
      )}
      {data && c && (
        <>
          <div className="mt-4 flex items-center gap-3">
            <WeatherIcon code={c.code} isDay={c.isDay} size={56} decorative />
            <div>
              <p className="tnum text-4xl font-light">{temp(c.temp, unit)}</p>
              <p className="text-sm text-muted">{labelFromCode(c.code)}</p>
            </div>
          </div>
          <dl className="mt-4 divide-y divide-[var(--line)] text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex items-center justify-between gap-2 py-2">
                <dt className="text-muted">{k}</dt>
                <dd className="tnum font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </div>
  );
}

export function CompareView({ cities, unit, recents, onClearRecents, onAdd, onRemove, onOpen }: Props) {
  const full = cities.length >= MAX_COMPARE;
  const [notice, setNotice] = useState('');
  const add = (loc: Location) => {
    if (cities.some((c) => c.id === loc.id)) {
      setNotice(`${loc.name} is already in the comparison.`);
      return;
    }
    setNotice('');
    onAdd(loc);
  };
  return (
    <div className="space-y-4">
      {/* `.glass` + `.reveal` make every card its own stacking layer, so the search popup (z-40) only stacks inside this
          card. Raising the card itself keeps the popup above the cards that follow (empty state, city columns). */}
      <div className="glass reveal relative z-20 p-5">
        <h2 className="text-xl font-semibold">Compare cities</h2>
        <p className="mb-4 mt-1 text-sm text-muted" role="status">
          {full ? `You’re comparing the maximum of ${MAX_COMPARE} cities. Remove one to add another.` : `Add up to ${MAX_COMPARE} cities and see them side by side.`}
        </p>
        {!full && <SearchBox onSelect={add} recents={recents} onClearRecents={onClearRecents} placeholder="Add a city to compare…" />}
        {notice && (
          <p role="status" className="mt-3 flex items-center gap-2 text-sm">
            <Icon name="alert" size={16} className="shrink-0 text-amber-400" />
            {notice}
          </p>
        )}
      </div>
      {cities.length === 0 ? (
        <div className="glass flex flex-col items-center gap-2 p-10 text-center">
          <Icon name="columns" size={34} className="text-accent" />
          <p className="font-medium">Nothing to compare yet</p>
          <p className="max-w-sm text-sm text-muted">Search for a city above, or use the Compare button on any city’s dashboard.</p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cities.map((c, i) => (
            <Column key={c.id} loc={c} unit={unit} i={i} onRemove={() => onRemove(c.id)} onOpen={() => onOpen(c)} />
          ))}
        </div>
      )}
    </div>
  );
}
