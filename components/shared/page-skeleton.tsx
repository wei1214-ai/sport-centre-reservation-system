/** Generic page skeleton shown instantly while a route's data loads. */
export function PageSkeleton() {
  return (
    <div className="grid gap-6" aria-busy="true" aria-label="Loading">
      <div className="grid gap-3">
        <div className="h-10 w-64 max-w-full animate-pulse rounded-full bg-line/70" />
        <div className="h-4 w-96 max-w-full animate-pulse rounded-full bg-line/50" />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="h-28 animate-pulse rounded-[var(--radius-lg)] bg-line/50" />
        <div className="h-28 animate-pulse rounded-[var(--radius-lg)] bg-line/50" />
        <div className="h-28 animate-pulse rounded-[var(--radius-lg)] bg-line/50" />
      </div>
      <div className="grid gap-4">
        <div className="h-40 animate-pulse rounded-[var(--radius-lg)] bg-line/40" />
        <div className="h-40 animate-pulse rounded-[var(--radius-lg)] bg-line/40" />
      </div>
    </div>
  );
}
