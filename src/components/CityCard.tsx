import { useForecast } from '../hooks/useForecast';
import type { Location, Unit } from '../types';
import { placeLabel, temp } from '../utils/format';
import { labelFromCode } from '../utils/weather';
import { Icon } from './Icon';
import { WeatherIcon } from './WeatherIcon';

interface Props {
  location: Location;
  unit: Unit;
  active?: boolean;
  compact?: boolean;
  onOpen: () => void;
  onRemove?: () => void;
  removeLabel?: string;
}

/** A city with a live mini-forecast. Requests are de-duplicated by the API layer cache. */
export function CityCard({ location, unit, active, compact, onOpen, onRemove, removeLabel = 'Remove' }: Props) {
  const { data, loading, error } = useForecast(location);
  const c = data?.current;
  const sub = error
    ? 'Weather unavailable'
    : loading
      ? 'Loading…'
      : compact
        ? labelFromCode(c?.code ?? null)
        : placeLabel(location, data?.timezone) || labelFromCode(c?.code ?? null);
  return (
    <div className={`group relative flex items-center ${active ? 'rounded-2xl ring-1 ring-accent' : ''}`}>
      <button
        type="button"
        onClick={onOpen}
        title={error ?? undefined}
        className={`glass-flat flex min-w-0 flex-1 items-center gap-3 text-left transition-colors hover:bg-[var(--glass-hover)] ${compact ? 'p-2.5 pr-11' : 'p-4 pr-12'}`}
        aria-label={`Show weather for ${location.name}`}
      >
        {loading ? <span className="skeleton h-9 w-9 shrink-0 rounded-full" /> : <WeatherIcon code={c?.code ?? null} isDay={c?.isDay ?? true} size={compact ? 34 : 44} decorative className="shrink-0" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{location.name}</span>
          <span className="block truncate text-xs text-muted">{sub}</span>
        </span>
        <span className="tnum text-lg font-semibold">{loading ? '' : temp(c?.temp ?? null, unit)}</span>
      </button>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`${removeLabel} ${location.name}`}
          className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-muted opacity-70 transition hover:bg-fg/10 hover:text-fg hover:opacity-100 focus-visible:opacity-100"
        >
          <Icon name="x" size={15} />
        </button>
      )}
    </div>
  );
}
