export function SkeletonCardList({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-3 animate-pulse">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="sovereign-card p-5 flex items-center justify-between gap-4">
          <div className="space-y-2.5 flex-1">
            <div className="h-4 bg-slate-200 rounded w-1/3" />
            <div className="h-3 bg-slate-100 rounded w-1/2" />
          </div>
          <div className="h-7 w-28 bg-slate-200 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function SkeletonTable({ rows = 5 }: { rows?: number }) {
  return (
    <div className="p-5 space-y-3 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="grid grid-cols-12 gap-4 items-center py-2">
          <div className="col-span-2 h-3.5 bg-slate-200 rounded" />
          <div className="col-span-4 h-3.5 bg-slate-200 rounded" />
          <div className="col-span-2 h-3.5 bg-slate-100 rounded" />
          <div className="col-span-2 h-6 bg-slate-100 rounded-full" />
          <div className="col-span-2 h-7 bg-slate-200 rounded-md" />
        </div>
      ))}
    </div>
  );
}
