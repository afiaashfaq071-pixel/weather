import type { Theme, Unit } from '../types';
import { Icon } from './Icon';

interface Props {
  unit: Unit;
  onUnit: (u: Unit) => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  onLocate: () => void;
  locating: boolean;
  onRefresh: () => void;
  refreshDisabled: boolean;
  refreshing: boolean;
}

const UNITS = [
  { id: 'metric', symbol: '°C', label: 'Celsius' },
  { id: 'imperial', symbol: '°F', label: 'Fahrenheit' },
] as const;

/** Unit switch, "use my location", refresh and theme buttons. */
export function Toolbar({ unit, onUnit, theme, onTheme, onLocate, locating, onRefresh, refreshDisabled, refreshing }: Props) {
  return (
    <div className="flex items-center gap-2">
      <div className="btn !gap-0 !p-1" role="group" aria-label="Temperature unit">
        {UNITS.map((u) => (
          <button
            key={u.id}
            type="button"
            aria-pressed={unit === u.id}
            aria-label={u.label}
            onClick={() => onUnit(u.id)}
            className={`min-h-8 rounded-lg px-2.5 text-sm font-semibold transition-colors ${unit === u.id ? 'bg-accent' : 'text-muted hover:text-fg'}`}
            style={unit === u.id ? { color: theme === 'dark' ? '#0B1220' : '#fff' } : undefined}
          >
            {u.symbol}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="btn !px-0"
        onClick={onLocate}
        data-active={locating}
        aria-label={locating ? 'Cancel finding my location' : 'Use my current location'}
        title={locating ? 'Waiting for your location — press to cancel' : 'Use my current location'}
      >
        {locating ? <span aria-hidden="true" className="spin h-4 w-4 rounded-full border-2 border-muted border-t-accent" /> : <Icon name="locate" />}
      </button>
      <button type="button" className="btn !px-0" onClick={onRefresh} disabled={refreshDisabled} aria-label="Refresh weather" title="Refresh weather">
        <Icon name="refresh" className={refreshing ? 'spin' : ''} />
      </button>
      <button
        type="button"
        className="btn !px-0"
        onClick={() => onTheme(theme === 'dark' ? 'light' : 'dark')}
        aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
        title="Toggle theme"
      >
        <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
      </button>
    </div>
  );
}
