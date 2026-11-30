import type { DayPoint, Forecast, Unit } from '../types';
import { fmtMonthDay, fmtWeekday, isNum, percent, temp } from '../utils/format';
import { cssVars } from '../utils/style';
import { labelFromCode } from '../utils/weather';
import { Icon } from './Icon';
import { WeatherIcon } from './WeatherIcon';

export function DailyForecast({ data, unit }: { data: Forecast; unit: Unit }) {
  const mins = data.daily.map((d) => d.min).filter(isNum);
  const maxs = data.daily.map((d) => d.max).filter(isNum);
  const lo = mins.length ? Math.min(...mins) : null;
  const hi = maxs.length ? Math.max(...maxs) : null;
  const span = lo !== null && hi !== null && hi > lo ? hi - lo : null;
  const todayKey = data.current.time.slice(0, 10);

  /** Position of this day's range inside the week's range, or null if it can't be drawn. */
  const bar = (d: DayPoint): { left: number; width: number } | null => {
    if (span === null || lo === null || !isNum(d.min) || !isNum(d.max)) return null;
    const left = ((d.min - lo) / span) * 100;
    const right = ((d.max - lo) / span) * 100;
    const left0 = Math.min(left, 94); // keep the minimum 6% pill inside the track
    return { left: left0, width: Math.min(Math.max(right - left, 6), 100 - left0) };
  };

  return (
    <section className="glass reveal min-w-0 p-5" style={cssVars({ '--i': 2 })} aria-labelledby="daily-h">
      <h2 id="daily-h" className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted">
        <Icon name="sun" size={16} /> 7-day forecast
      </h2>
      {data.daily.length === 0 && <p className="py-4 text-sm text-muted">Daily forecast data isn’t available for this location right now.</p>}
      <ul className="divide-y divide-[var(--line)]">
        {data.daily.map((d) => {
          const b = bar(d);
          return (
            <li
              key={d.date}
              className="grid grid-cols-[3.5rem_2.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 sm:grid-cols-[5rem_2.75rem_minmax(0,1.2fr)_3.5rem_minmax(0,2fr)] sm:gap-x-4"
            >
              <div>
                <p className="text-sm font-semibold">{d.date === todayKey ? 'Today' : fmtWeekday(d.date)}</p>
                <p className="text-xs text-muted">{fmtMonthDay(d.date)}</p>
              </div>
              <WeatherIcon code={d.code} size={40} decorative />
              <p className="min-w-0 truncate text-sm">{labelFromCode(d.code)}</p>
              <p className="tnum flex items-center justify-end gap-1 text-xs text-sky sm:justify-start" title="Chance of precipitation">
                <Icon name="drop" size={12} />
                {percent(d.pop)}
              </p>
              <div className="tnum col-span-4 flex items-center gap-3 text-sm sm:col-span-1">
                <span className="w-9 text-right text-muted">{temp(d.min, unit)}</span>
                <div className="relative h-1.5 flex-1 rounded-full bg-fg/15" aria-hidden="true">
                  {b && <div className="absolute inset-y-0 rounded-full bg-gradient-to-r from-ice to-sky" style={{ left: `${b.left}%`, width: `${b.width}%` }} />}
                </div>
                <span className="w-9 font-semibold">{temp(d.max, unit)}</span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
