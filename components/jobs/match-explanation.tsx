"use client";

import { useEffect, useState } from "react";
import { explainMatch, type ExplainResult } from "@/app/(app)/jobs/actions";
import { Skeleton } from "@/components/ui/progress";

/** Fetches (or reuses) the lazy AI explanation when the job page opens. */
export function MatchExplanation({ jobId, initial }: { jobId: string; initial: ExplainResult | null }) {
  const [state, setState] = useState<ExplainResult | null>(initial);
  useEffect(() => {
    if (initial) return;
    let alive = true;
    void explainMatch(jobId).then((r) => alive && setState(r));
    return () => {
      alive = false;
    };
  }, [jobId, initial]);

  if (!state) {
    return (
      <div className="flex flex-col gap-2" aria-label="Writing an explanation">
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-3/4" />
      </div>
    );
  }
  if (!state.ok) return <p className="text-meta text-muted-foreground">{state.error}</p>;
  const e = state.explanation;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-body">{e.summary}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {e.strengths.length ? (
          <div>
            <p className="mb-1 text-meta font-medium text-primary">Going for you</p>
            <ul className="flex flex-col gap-1 text-meta text-muted-foreground">
              {e.strengths.map((s) => (
                <li key={s}>• {s}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {e.gaps.length ? (
          <div>
            <p className="mb-1 text-meta font-medium text-warning">Worth knowing</p>
            <ul className="flex flex-col gap-1 text-meta text-muted-foreground">
              {e.gaps.map((g) => (
                <li key={g}>• {g}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
