import { Check, TrendingDown, TrendingUp } from "lucide-react";
import type { DemandView } from "@/lib/insights/store";
import { FAMILY_LABEL } from "@/lib/insights/skill-demand";

export const regionName = (code: string) => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
};

/** "What employers ask for": share of recent jobs per skill, trend, and whether you have it (BUILD.md §13). */
export function DemandList({ view }: { view: DemandView }) {
  const place = view.city || regionName(view.country);
  return (
    <div className="flex flex-col gap-3" aria-label={`Skills for ${FAMILY_LABEL[view.family] ?? view.family} jobs`}>
      <h3 className="text-body font-medium">
        {(FAMILY_LABEL[view.family] ?? view.family).replace(/^./, (c) => c.toUpperCase())} jobs in {place}
      </h3>
      <ul className="flex flex-col gap-2.5">
        {view.skills.map((s) => {
          const pct = Math.round(s.share * 100);
          const pts = s.trend === null ? 0 : Math.round(s.trend * 100);
          return (
            <li key={s.skill} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-3 sm:grid-cols-[minmax(0,12rem)_1fr_7rem]">
              <span className="truncate text-body">{s.skill}</span>
              <span className="flex items-center gap-2">
                <span className="h-1.5 flex-1 overflow-hidden rounded-chip bg-muted" aria-hidden>
                  <span className={s.have ? "block h-full bg-primary" : "block h-full bg-muted-foreground/40"} style={{ width: `${pct}%` }} />
                </span>
                <span className="w-10 text-right text-meta tabular-nums">{pct}%</span>
                {Math.abs(pts) >= 5 ? (
                  <span className="inline-flex w-14 items-center gap-0.5 text-meta tabular-nums text-muted-foreground" title="Change vs the 30 days before">
                    {pts > 0 ? <TrendingUp className="size-3.5 stroke-[1.5]" aria-hidden /> : <TrendingDown className="size-3.5 stroke-[1.5]" aria-hidden />}
                    {pts > 0 ? "+" : ""}
                    {pts}
                  </span>
                ) : (
                  <span className="w-14" />
                )}
              </span>
              <span className={s.have ? "inline-flex items-center gap-1 text-meta text-primary" : "text-meta text-muted-foreground"}>
                {s.have ? (
                  <>
                    <Check className="size-3.5 stroke-[1.5]" aria-hidden /> You have it
                  </>
                ) : (
                  "To learn"
                )}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-meta text-muted-foreground">
        Share of {view.total} jobs posted in the last 30 days that ask for each skill. Changes are in percentage points vs the 30 days before.
        {view.computedAt ? ` Updated ${new Date(view.computedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}.` : ""}
      </p>
    </div>
  );
}
