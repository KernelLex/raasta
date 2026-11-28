import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import type { CareerFit } from "@/lib/ai/tasks/career-fit";
import { hostOf } from "./roadmap";

const LIKELIHOOD = { high: { tone: "positive", word: "Good chance" }, medium: { tone: "warning", word: "Possible" }, low: { tone: "neutral", word: "A stretch for now" } } as const;

type Pay = { text: string; source_url: string; source_label?: string };
type RoleView = {
  title: string;
  likelihood: "high" | "medium" | "low";
  why: string;
  gaps: string[];
  typical_pay: Pay;
  matching_jobs?: number;
  sample_jobs?: { id: string; title: string; company: string; score: number }[];
};
export type FitDocV1 = { version?: 1; fit: CareerFit; sources: { url: string; title: string }[]; country: string };
export type FitDocV2 = { version: 2; fit: { roles: RoleView[]; next_step: string }; matches: number; country: string };

/** Career Fit (v1: web research; v2: real job data, Phase 7). */
export function CareerFitView({ doc }: { doc: FitDocV1 | FitDocV2 }) {
  const roles: RoleView[] = doc.fit.roles;
  const sources = doc.version === 2 ? [] : doc.sources;
  return (
    <>
      <div className="flex flex-col gap-4">
        {roles.map((r) => (
          <Card key={r.title} className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lead font-medium">{r.title}</h3>
              <Chip tone={LIKELIHOOD[r.likelihood].tone}>{LIKELIHOOD[r.likelihood].word}</Chip>
            </div>
            <p className="text-body text-muted-foreground">{r.why}</p>
            {r.gaps.length ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-meta text-muted-foreground">To work on:</span>
                {r.gaps.map((g) => (
                  <Chip key={g}>{g}</Chip>
                ))}
              </div>
            ) : null}
            {r.matching_jobs !== undefined ? (
              <div className="flex flex-col gap-1.5">
                <p className="text-meta text-muted-foreground">
                  <span className="text-foreground tabular-nums">{r.matching_jobs}</span> {r.matching_jobs === 1 ? "job" : "jobs"} in your feed fit this role
                </p>
                {r.sample_jobs?.length ? (
                  <ul className="flex flex-col gap-1">
                    {r.sample_jobs.map((j) => (
                      <li key={j.id}>
                        <Link href={`/jobs/${j.id}`} className="text-meta text-primary hover:underline">
                          {j.title} · {j.company}
                        </Link>{" "}
                        <span className="text-meta tabular-nums text-muted-foreground">{j.score}% match</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
            {r.typical_pay.text ? (
              <p className="text-meta text-muted-foreground">
                Typical pay: <span className="text-foreground">{r.typical_pay.text}</span>{" "}
                {r.typical_pay.source_url ? (
                  <a href={r.typical_pay.source_url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                    ({hostOf(r.typical_pay.source_url)})
                  </a>
                ) : r.typical_pay.source_label ? (
                  <span>({r.typical_pay.source_label})</span>
                ) : null}
              </p>
            ) : null}
          </Card>
        ))}
      </div>
      <p className="text-body">{doc.fit.next_step}</p>
      {sources.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-meta font-medium text-muted-foreground">Sources</h3>
          <ul className="flex flex-col gap-1.5">
            {sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-meta text-primary hover:underline">
                  <ExternalLink className="size-3.5 stroke-[1.5]" aria-hidden />
                  {s.title || hostOf(s.url)}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </>
  );
}
