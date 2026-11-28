import { ArrowRight, CircleCheck } from "lucide-react";
import Link from "next/link";
import { Chip } from "@/components/ui/chip";
import { Progress } from "@/components/ui/progress";
import type { MissingReport } from "@/lib/vault/missing-info";

const TONE = { high: "danger", medium: "warning", low: "neutral" } as const;
const WORD = { high: "Important", medium: "Helpful", low: "Nice to have" } as const;

/** Completion % and "fix now" links (BUILD.md §11.3). `hrefBase` is "" on /vault itself. */
export function MissingChecklist({ report, hrefBase = "/vault", limit }: { report: MissingReport; hrefBase?: string; limit?: number }) {
  const items = limit ? report.items.slice(0, limit) : report.items;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex items-baseline justify-between">
          <p className="text-body font-medium">Your vault is {report.percent}% complete</p>
          <p className="text-meta text-muted-foreground tabular-nums">
            {report.items.length === 0 ? "Nothing missing" : `${report.items.length} to fill in`}
          </p>
        </div>
        <Progress value={report.percent} label="Vault completeness" />
      </div>

      {report.items.length === 0 ? (
        <p className="flex items-center gap-2 text-body text-primary">
          <CircleCheck className="size-4 stroke-[1.5]" aria-hidden /> Everything we check for is there.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {items.map((m) => (
            <li key={m.path}>
              <Link href={`${hrefBase}#${m.anchor}`} className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-muted">
                <span className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                  <Chip tone={TONE[m.severity]} className="self-start">{WORD[m.severity]}</Chip>
                  <span className="text-body">{m.message}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
