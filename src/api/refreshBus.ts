// Tiny pub/sub so one "Refresh" press can refetch every forecast currently on screen
// (current city, favorites, compared cities) without threading props through every component.
type Listener = () => void;

const listeners = new Set<Listener>();

/** Subscribe to refresh requests. Returns the unsubscribe function. */
export function onRefreshAll(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function refreshAll(): void {
  listeners.forEach((fn) => fn());
}
