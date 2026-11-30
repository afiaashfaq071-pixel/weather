import type { Location, Unit } from '../types';
import { CityCard } from './CityCard';
import { Icon } from './Icon';

interface Props {
  favorites: Location[];
  unit: Unit;
  onOpen: (l: Location) => void;
  onRemove: (id: string) => void;
  onBrowse: () => void;
}

export function FavoritesView({ favorites, unit, onOpen, onRemove, onBrowse }: Props) {
  return (
    <div className="space-y-4">
      <div className="glass reveal p-5">
        <h2 className="text-xl font-semibold">Favorite cities</h2>
        <p className="mt-1 text-sm text-muted">Live conditions for the places you care about.</p>
      </div>
      {favorites.length === 0 ? (
        <div className="glass flex flex-col items-center gap-3 p-10 text-center">
          <Icon name="star" size={34} className="text-amber-300" />
          <p className="font-medium">No favorites yet</p>
          <p className="max-w-sm text-sm text-muted">Open a city and tap the star to save it here.</p>
          <button type="button" className="btn" onClick={onBrowse}>Find a city</button>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {favorites.map((f) => (
            <CityCard key={f.id} location={f} unit={unit} onOpen={() => onOpen(f)} onRemove={() => onRemove(f.id)} removeLabel="Remove favorite" />
          ))}
        </div>
      )}
    </div>
  );
}
