export function WeatherSkeleton() {
  return (
    <div className="space-y-4" role="status" aria-live="polite" aria-label="Loading weather">
      <div className="glass p-5 sm:p-8">
        <div className="skeleton h-8 w-48" />
        <div className="skeleton mt-2 h-4 w-32" />
        <div className="mt-8 flex items-center gap-6">
          <div className="skeleton h-28 w-28 rounded-full" />
          <div className="space-y-3">
            <div className="skeleton h-16 w-40" />
            <div className="skeleton h-5 w-28" />
          </div>
        </div>
      </div>
      <div className="glass p-5">
        <div className="flex gap-3 overflow-hidden">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="skeleton h-32 w-[84px] shrink-0" />
          ))}
        </div>
      </div>
      <div className="glass space-y-3 p-5">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="skeleton h-10" />
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="skeleton h-28 rounded-3xl" />
        ))}
      </div>
      <span className="sr-only">Loading weather…</span>
    </div>
  );
}
