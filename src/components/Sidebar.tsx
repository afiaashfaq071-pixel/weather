import type { Location, Unit, View } from '../types';
import { CityCard } from './CityCard';
import { Icon, type IconName } from './Icon';

const NAV: { id: View; label: string; icon: IconName }[] = [
  { id: 'weather', label: 'Weather', icon: 'home' },
  { id: 'favorites', label: 'Favorites', icon: 'star' },
  { id: 'compare', label: 'Compare', icon: 'columns' },
];

export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-sky to-ice text-navy shadow-lg shadow-sky/30">
        <Icon name="cloud" size={20} filled />
      </span>
      <span className="hidden text-lg font-semibold tracking-tight min-[430px]:inline">Atmosphere</span>
    </div>
  );
}

interface Props {
  view: View;
  onView: (v: View) => void;
  favorites: Location[];
  current: Location | null;
  unit: Unit;
  onOpen: (l: Location) => void;
  onRemoveFavorite: (id: string) => void;
}

export function Sidebar({ view, onView, favorites, current, unit, onOpen, onRemoveFavorite }: Props) {
  return (
    <aside className="glass rail hidden w-64 shrink-0 flex-col gap-6 p-5 lg:sticky lg:top-4 lg:flex" aria-label="Sidebar">
      <Logo />
      <nav aria-label="Main" className="flex flex-col gap-1">
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            data-active={view === n.id}
            aria-current={view === n.id ? 'page' : undefined}
            onClick={() => onView(n.id)}
            className="btn !justify-start !border-transparent !bg-transparent data-[active=true]:!border-[color-mix(in_srgb,var(--accent)_55%,transparent)] data-[active=true]:!bg-[color-mix(in_srgb,var(--accent)_22%,transparent)]"
          >
            <Icon name={n.icon} size={18} />
            {n.label}
          </button>
        ))}
      </nav>
      <div className="flex min-h-0 flex-1 flex-col">
        <h2 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
          <Icon name="star" size={14} /> Favorite cities
        </h2>
        <div className="-mx-1 min-h-0 flex-1 space-y-2 overflow-y-auto px-1 pb-1">
          {favorites.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[var(--line)] p-3 text-xs leading-relaxed text-muted">
              Tap the star on any city to pin it here.
            </p>
          ) : (
            favorites.map((f) => (
              <CityCard key={f.id} location={f} unit={unit} compact active={current?.id === f.id} onOpen={() => onOpen(f)} onRemove={() => onRemoveFavorite(f.id)} removeLabel="Remove favorite" />
            ))
          )}
        </div>
      </div>
    </aside>
  );
}

export function BottomNav({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <nav
      aria-label="Main"
      className="glass fixed inset-x-3 bottom-3 z-30 grid grid-cols-3 gap-1 rounded-2xl p-1.5 lg:hidden"
      style={{ marginBottom: 'env(safe-area-inset-bottom)' }}
    >
      {NAV.map((n) => (
        <button
          key={n.id}
          type="button"
          data-active={view === n.id}
          aria-current={view === n.id ? 'page' : undefined}
          onClick={() => onView(n.id)}
          className="btn !flex-col !gap-0.5 !border-transparent !bg-transparent !py-1.5 text-[11px] data-[active=true]:!border-[color-mix(in_srgb,var(--accent)_55%,transparent)] data-[active=true]:!bg-[color-mix(in_srgb,var(--accent)_22%,transparent)]"
        >
          <Icon name={n.icon} size={20} />
          {n.label}
        </button>
      ))}
    </nav>
  );
}
