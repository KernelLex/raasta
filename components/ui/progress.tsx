import { cn } from "@/lib/utils";

/** Thin, quiet progress bar. */
export function Progress({ value, className, label }: { value: number; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, Math.round(value)));
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={v}
      aria-label={label}
      className={cn("h-1.5 w-full overflow-hidden rounded-chip bg-muted", className)}
    >
      <div className="h-full rounded-chip bg-primary transition-[width] duration-200 ease-out" style={{ width: `${v}%` }} />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("animate-pulse rounded-control bg-muted", className)} />;
}
