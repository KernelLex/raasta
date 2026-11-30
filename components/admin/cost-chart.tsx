import { formatDate } from "@/lib/format/date";
type Day = { day: string; total: number; calls: number; byModel: Record<string, number> };

const usd = (n: number) => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
const label = (d: string) => formatDate(`${d}T00:00:00Z`); // a calendar day: 00:00 UTC is the same day in India

/**
 * Daily AI cost, last 14 days (BUILD.md §15). One series, so one hue (primary) and no legend; per-day hover shows
 * the split by model; a table view sits underneath.
 */
export function CostChart({ days }: { days: Day[] }) {
  const max = Math.max(0.01, ...days.map((d) => d.total));
  const total = days.reduce((s, d) => s + d.total, 0);
  return (
    <figure className="flex flex-col gap-3">
      <div className="relative h-40" role="img" aria-label={`AI cost per day for the last 14 days, ${usd(total)} in total, highest ${usd(max)}.`}>
        {[1, 0.5].map((f) => (
          <div key={f} className="absolute inset-x-0 border-t border-border" style={{ bottom: `${f * 100}%` }}>
            <span className="absolute -top-2.5 right-0 bg-background pl-1 text-meta tabular-nums text-muted-foreground">{usd(max * f)}</span>
          </div>
        ))}
        <div className="absolute inset-x-0 bottom-0 border-t border-border" />
        <div className="absolute inset-0 right-12 flex items-end gap-[2px]">
          {days.map((d) => (
            <div key={d.day} className="group relative flex h-full flex-1 items-end" tabIndex={0} aria-label={`${label(d.day)}: ${usd(d.total)}, ${d.calls} calls`}>
              <div className="w-full rounded-t-[4px] bg-primary transition-opacity group-hover:opacity-80" style={{ height: d.total ? `max(2px, ${(d.total / max) * 100}%)` : 0 }} />
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-max max-w-56 -translate-x-1/2 rounded-control border border-border bg-card px-3 py-2 text-meta shadow-pop group-hover:block group-focus:block">
                <p className="font-medium">
                  {label(d.day)} · {usd(d.total)}
                </p>
                <p className="text-muted-foreground">{d.calls} calls</p>
                {Object.entries(d.byModel)
                  .sort((a, b) => b[1] - a[1])
                  .map(([m, c]) => (
                    <p key={m} className="tabular-nums text-muted-foreground">
                      {m}: {usd(c)}
                    </p>
                  ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="flex justify-between pr-12 text-meta text-muted-foreground">
        <span>{label(days[0].day)}</span>
        <span>{label(days[days.length - 1].day)}</span>
      </div>
      <details className="text-meta">
        <summary className="cursor-pointer select-none text-muted-foreground">Show as a table</summary>
        <table className="mt-2 w-full max-w-sm text-left">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-1 font-normal">Day</th>
              <th className="py-1 text-right font-normal">Calls</th>
              <th className="py-1 text-right font-normal">Cost</th>
            </tr>
          </thead>
          <tbody className="tabular-nums">
            {days.map((d) => (
              <tr key={d.day} className="border-t border-border">
                <td className="py-1">{label(d.day)}</td>
                <td className="py-1 text-right">{d.calls}</td>
                <td className="py-1 text-right">{usd(d.total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
