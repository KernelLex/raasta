import { AlertTriangle, MessageSquareText } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import type { InterviewPrep } from "@/lib/ai/tasks/interview-prep";

const CATEGORY = { technical: "Technical", behavioral: "Behavioural", company: "About the company" } as const;

/** Interview prep (BUILD.md §14/E3): rounds, questions, topics and STAR stories from your own vault. */
export function PrepView({ prep, jobId }: { prep: InterviewPrep; jobId: string }) {
  return (
    <div className="flex flex-col gap-10">
      {prep.rounds.length ? (
        <div className="flex flex-col gap-3">
          <h3 className="text-lead font-medium">Likely rounds</h3>
          <ol className="flex flex-col gap-2">
            {prep.rounds.map((r, i) => (
              <li key={i} className="flex gap-3">
                <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-chip bg-muted text-meta tabular-nums">{i + 1}</span>
                <span className="text-body">
                  <span className="font-medium">{r.name}.</span> <span className="text-muted-foreground">{r.what}</span>
                </span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <div className="flex flex-col gap-5">
        <h3 className="text-lead font-medium">Questions to practise</h3>
        {(["technical", "behavioral", "company"] as const).map((cat) => {
          const qs = prep.questions.map((q, i) => ({ ...q, i })).filter((q) => q.category === cat);
          if (!qs.length) return null;
          return (
            <div key={cat} className="flex flex-col gap-2">
              <h4 className="text-meta font-medium text-muted-foreground">{CATEGORY[cat]}</h4>
              <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
                {qs.map((q) => (
                  <li key={q.i} className="flex items-start justify-between gap-4 px-5 py-3">
                    <div className="min-w-0">
                      <p className="text-body">{q.question}</p>
                      <p className="text-meta text-muted-foreground">
                        {q.why}
                        {q.citations.map((u, k) => (
                          <a key={u} href={u} target="_blank" rel="noreferrer" className="ml-1 align-super text-primary hover:underline">
                            [{k + 1}]
                          </a>
                        ))}
                      </p>
                    </div>
                    <Link href={`/jobs/${jobId}/prep?q=${q.i}#practice`} scroll={false} className="inline-flex shrink-0 items-center gap-1 text-meta text-primary hover:underline">
                      <MessageSquareText className="size-3.5 stroke-[1.5]" aria-hidden /> Practise
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>

      {prep.topics.length ? (
        <div className="flex flex-col gap-3">
          <h3 className="text-lead font-medium">Topics to revise</h3>
          <ul className="flex flex-col gap-1.5">
            {prep.topics.map((t, i) => (
              <li key={i} className="text-body">
                <span className="font-medium">{t.topic}</span> <span className="text-meta text-muted-foreground">· {t.requirement}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {prep.stories.length ? (
        <div className="flex flex-col gap-3">
          <h3 className="text-lead font-medium">Your stories (STAR)</h3>
          <p className="text-meta text-muted-foreground">Built only from points in your vault. Each one shows where it came from.</p>
          {prep.stories.map((s, i) => (
            <Card key={i} className="flex flex-col gap-3" aria-label={`Story: ${s.title}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-body font-medium">{s.title}</h4>
                <Chip>{s.fits}</Chip>
              </div>
              <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5 text-body">
                <dt className="text-meta text-muted-foreground">Situation</dt>
                <dd>{s.situation}</dd>
                <dt className="text-meta text-muted-foreground">Task</dt>
                <dd>{s.task}</dd>
                <dt className="text-meta text-muted-foreground">Action</dt>
                <dd>{s.action}</dd>
                <dt className="text-meta text-muted-foreground">Result</dt>
                <dd>{s.result}</dd>
              </dl>
              <div className="flex flex-col gap-1 border-t border-border pt-3">
                <p className="text-meta text-muted-foreground">From your vault:</p>
                {s.sources.map((b) => (
                  <p key={b.id} className="text-meta" data-source-id={b.id}>
                    “{b.text}”
                  </p>
                ))}
              </div>
              {s.issues.length ? (
                <p className="inline-flex items-start gap-1.5 text-meta text-warning">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0 stroke-[1.5]" aria-hidden /> Check before using: {s.issues.flatMap((x) => x.reasons).join(" ")}
                </p>
              ) : null}
            </Card>
          ))}
        </div>
      ) : null}
    </div>
  );
}
