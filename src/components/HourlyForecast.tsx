import type { Forecast, Unit } from '../types';
import { fmtHour, percent, temp } from '../utils/format';
import { cssVars } from '../utils/style';
import { labelFromCode } from '../utils/weather';
import { Icon } from './Icon';
import { WeatherIcon } from './WeatherIcon';

export function HourlyForecast({ data, unit }: { data: Forecast; unit: Unit }) {
  return (
    <section className="glass reveal min-w-0 p-5" style={cssVars({ '--i': 1 })} aria-labelledby="hourly-h">
      <h2 id="hourly-h" className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-muted">
        <Icon name="clock" size={16} /> Next 24 hours
      </h2>
      {data.hourly.length === 0 && <p className="py-4 text-sm text-muted">Hourly forecast data isn’t available for this location right now.</p>}
      <ul tabIndex={0} aria-labelledby="hourly-h" className="hscroll -mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
        {data.hourly.map((h, i) => (
          <li
            key={h.time}
            title={labelFromCode(h.code)}
            className={`glass-flat flex w-[84px] shrink-0 flex-col items-center gap-1.5 px-2 py-3 ${i === 0 ? 'border-accent bg-accent/15' : ''}`}
          >
            <span className="text-xs font-medium text-muted">{i === 0 ? 'Now' : fmtHour(h.time)}</span>
            <WeatherIcon code={h.code} isDay={h.isDay} size={40} />
            <span className="tnum text-lg font-semibold">{temp(h.temp, unit)}</span>
            <span className="tnum flex items-center gap-1 text-xs text-sky">
              <Icon name="drop" size={12} />
              {percent(h.pop)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
