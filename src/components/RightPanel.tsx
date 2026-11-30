import type { Forecast, Location, Unit } from '../types';
import { daylight, fmtTime, fmtWeekday, isNum, percent, rain, temp } from '../utils/format';
import { cssVars } from '../utils/style';
import { labelFromCode } from '../utils/weather';
import { CityCard } from './CityCard';
import { Icon } from './Icon';

interface Props {
  favorites: Location[];
  recents: Location[];
  data: Forecast | null;
  unit: Unit;
  current: Location | null;
  onOpen: (l: Location) => void;
  onRemoveFavorite: (id: string) => void;
}

/** Plain-language summary built only from values that were actually returned; missing data is skipped. */
function summary(data: Forecast, unit: Unit): string[] {
  const out: string[] = [];
  const d = data.daily[0];
  if (d) {
    const parts: string[] = [];
    if (d.code !== null) parts.push(labelFromCode(d.code).toLowerCase());
    if (isNum(d.max)) parts.push(`high ${temp(d.max, unit)}`);
    if (isNum(d.min)) parts.push(`low ${temp(d.min, unit)}`);
    if (parts.length) out.push(`Today: ${parts.join(', ')}.`);
    if (isNum(d.pop)) out.push(d.pop >= 50 ? `Rain is likely today (${percent(d.pop)} chance).` : `Rain chance today is ${percent(d.pop)}.`);
  }
  const next = data.hourly.find((h, i) => i > 0 && (h.pop ?? 0) >= 50);
  if (next) out.push(`Higher rain chance around ${fmtTime(next.time)}.`);
  if (out.length === 0) out.push('No summary is available for this location right now.');
  return out;
}

export function RightPanel({ favorites, recents, data, unit, current, onOpen, onRemoveFavorite }: Props) {
  const wet = data?.daily.filter((d) => (d.pop ?? 0) >= 50).map((d) => fmtWeekday(d.date)) ?? [];
  const sums = data?.daily.map((d) => d.precipSum).filter(isNum) ?? [];
  const weekRain = sums.length ? sums.reduce((a, b) => a + b, 0) : null;
  const hasPop = data?.daily.some((d) => isNum(d.pop)) ?? false;

  return (
    <aside className="hidden w-80 shrink-0 flex-col gap-4 xl:flex" aria-label="Additional information">
      <section className="glass reveal p-5" aria-labelledby="fav-h">
        <h2 id="fav-h" className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted">
          <Icon name="star" size={16} /> Favorite locations
        </h2>
        {favorites.length === 0 ? (
          <p className="text-sm leading-relaxed text-muted">No favorites yet. Use the star on a city’s card to save it for quick access.</p>
        ) : (
          <div className="space-y-2">
            {favorites.map((f) => (
              <CityCard key={f.id} location={f} unit={unit} compact active={current?.id === f.id} onOpen={() => onOpen(f)} onRemove={() => onRemoveFavorite(f.id)} removeLabel="Remove favorite" />
            ))}
          </div>
        )}
      </section>

      {data && (
        <section className="glass reveal p-5" style={cssVars({ '--i': 1 })} aria-labelledby="glance-h">
          <h2 id="glance-h" className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted">
            <Icon name="sparkle" size={16} /> Today at a glance
          </h2>
          <ul className="space-y-2 text-sm leading-relaxed">
            {summary(data, unit).map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
            <div className="glass-flat p-3">
              <dt className="text-xs text-muted">Daylight</dt>
              <dd className="tnum font-semibold">{daylight(data.daily[0]?.sunrise ?? null, data.daily[0]?.sunset ?? null)}</dd>
            </div>
            <div className="glass-flat p-3">
              <dt className="text-xs text-muted">Week rain</dt>
              <dd className="tnum font-semibold">{rain(weekRain, unit)}</dd>
            </div>
          </dl>
          {hasPop && <p className="mt-3 text-xs text-muted">{wet.length ? `Wetter days: ${wet.join(', ')}.` : 'No high-rain days expected this week.'}</p>}
        </section>
      )}

      {recents.length > 0 && (
        <section className="glass reveal p-5" style={cssVars({ '--i': 2 })} aria-labelledby="rec-h">
          <h2 id="rec-h" className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted">
            <Icon name="clock" size={16} /> Recent searches
          </h2>
          <ul className="flex flex-wrap gap-2">
            {recents.map((r) => (
              <li key={r.id}>
                <button type="button" className="btn !min-h-8 text-sm" onClick={() => onOpen(r)}>
                  {r.name}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
