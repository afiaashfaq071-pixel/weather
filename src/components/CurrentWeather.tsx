import { useClock } from '../hooks/useClock';
import type { Forecast, Location, Unit } from '../types';
import { agoLabel, placeLabel, temp } from '../utils/format';
import { cssVars } from '../utils/style';
import { labelFromCode } from '../utils/weather';
import { Icon } from './Icon';
import { WeatherIcon } from './WeatherIcon';

interface Props {
  location: Location;
  data: Forecast;
  unit: Unit;
  isFavorite: boolean;
  inCompare: boolean;
  onToggleFavorite: () => void;
  onAddCompare: () => void;
}

export function CurrentWeather({ location, data, unit, isFavorite, inCompare, onToggleFavorite, onAddCompare }: Props) {
  const tz = data.timezone || location.timezone;
  const clock = useClock(tz);
  const c = data.current;
  const today = data.daily[0];
  const place = placeLabel(location, tz);

  return (
    <section className="glass reveal relative overflow-hidden p-5 sm:p-8" style={cssVars({ '--i': 0 })} aria-label="Current weather">
      <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-sky/20 blur-3xl" />
      <div className="relative flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            <Icon name="pin" className="shrink-0 text-accent" />
            <span className="line-clamp-2 break-words">{location.name}</span>
          </h1>
          <p className="mt-1 line-clamp-2 text-sm text-muted">{place}</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            className="btn"
            data-active={isFavorite}
            aria-label={isFavorite ? `Remove ${location.name} from favorites` : `Add ${location.name} to favorites`}
            onClick={onToggleFavorite}
          >
            <Icon name="star" filled={isFavorite} className={isFavorite ? 'text-amber-300' : ''} />
          </button>
          <button
            type="button"
            className="btn"
            data-active={inCompare}
            aria-label={inCompare ? `Open comparison (${location.name} is in it)` : `Add ${location.name} to comparison`}
            onClick={onAddCompare}
          >
            <Icon name={inCompare ? 'check' : 'columns'} />
            <span className="hidden text-sm sm:inline">{inCompare ? 'Comparing' : 'Compare'}</span>
          </button>
        </div>
      </div>

      <div className="relative mt-6 flex flex-col items-center gap-4 sm:flex-row sm:justify-between">
        <div className="flex items-center gap-4 sm:gap-6">
          <WeatherIcon code={c.code} isDay={c.isDay} size={132} animated decorative className="shrink-0 drop-shadow-xl max-sm:h-[104px] max-sm:w-[104px]" />
          <div>
            <p className="tnum text-7xl font-light leading-none tracking-tighter sm:text-8xl">{temp(c.temp, unit)}</p>
            <p className="mt-2 text-lg font-medium">{labelFromCode(c.code)}</p>
            <p className="text-sm text-muted">Feels like {temp(c.feels, unit)}</p>
          </div>
        </div>

        <div className="flex w-full flex-row justify-between gap-4 sm:w-auto sm:flex-col sm:items-end sm:text-right">
          <div>
            <p className="tnum text-3xl font-semibold sm:text-4xl">{clock?.time ?? '—'}</p>
            <p className="text-sm text-muted">{clock?.date ?? ''}</p>
          </div>
          <div className="tnum flex items-center gap-3 text-sm sm:justify-end">
            <span className="flex items-center gap-1"><Icon name="arrow" size={16} className="text-sky" />{temp(today?.max ?? null, unit)}</span>
            <span className="flex items-center gap-1"><Icon name="arrow" size={16} className="rotate-180 text-ice" />{temp(today?.min ?? null, unit)}</span>
          </div>
        </div>
      </div>
      <p className="relative mt-5 text-xs text-muted">Updated {agoLabel(data.fetchedAt)} · Data by Open-Meteo</p>
    </section>
  );
}
