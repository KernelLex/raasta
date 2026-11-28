"use client";

import { AlertTriangle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { practiceAction } from "@/app/(app)/jobs/[id]/prep/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Input, Textarea } from "@/components/ui/field";
import type { PracticeDoc } from "@/lib/interview/store";

/** Practice mode (BUILD.md §14/E3): type an answer, get feedback and a better version from your real experience. */
export function Practice({ jobId, questions, initialQuestion, history, primary }: { jobId: string; questions: string[]; initialQuestion: string; history: PracticeDoc[]; primary: boolean }) {
  const router = useRouter();
  const [question, setQuestion] = useState(initialQuestion);
  const [answer, setAnswer] = useState("");
  const [result, setResult] = useState<PracticeDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const submit = () =>
    start(async () => {
      setError(null);
      const res = await practiceAction({ jobId, question, answer });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setResult(res.doc);
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-meta font-medium">
          Question
          <Input list="prep-questions" value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Pick one from above or type your own" />
          <datalist id="prep-questions">{questions.map((q) => <option key={q} value={q} />)}</datalist>
        </label>
        <label className="flex flex-col gap-1.5 text-meta font-medium">
          Your answer
          <Textarea value={answer} onChange={(e) => setAnswer(e.target.value)} className="min-h-40" placeholder="Answer as you would in the interview. A few sentences is enough." />
        </label>
        <Button variant={primary ? "primary" : "secondary"} className="self-start" onClick={submit} disabled={pending || question.trim().length < 5 || answer.trim().length < 20}>
          {pending ? "Reading your answer…" : "Get feedback"}
        </Button>
        {error ? <p className="text-meta text-destructive">{error}</p> : null}
      </Card>
      {result ? <FeedbackCard doc={result} /> : null}
      {history.length ? (
        <details className="text-meta">
          <summary className="cursor-pointer select-none text-muted-foreground">Earlier practice ({history.length})</summary>
          <div className="mt-3 flex flex-col gap-4">
            {history.map((h, i) => (
              <FeedbackCard key={i} doc={h} />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function Score({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-meta text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1" aria-label={`${label}: ${value} out of 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} className={n <= value ? "h-1.5 w-5 rounded-chip bg-primary" : "h-1.5 w-5 rounded-chip bg-muted"} />
        ))}
        <span className="ml-1 text-meta tabular-nums">{value}/5</span>
      </span>
    </div>
  );
}

export function FeedbackCard({ doc }: { doc: PracticeDoc }) {
  const f = doc.feedback;
  return (
    <Card className="flex flex-col gap-4" aria-label="Feedback">
      <p className="text-meta text-muted-foreground">{doc.question}</p>
      <div className="flex flex-wrap gap-6">
        <Score label="Structure" value={f.scores.structure} />
        <Score label="Specific" value={f.scores.specificity} />
        <Score label="On point" value={f.scores.relevance} />
      </div>
      {f.went_well.length ? (
        <div>
          <h4 className="text-meta font-medium">What worked</h4>
          <ul className="mt-1 list-disc pl-5 text-body text-muted-foreground">{f.went_well.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
      ) : null}
      {f.improve.length ? (
        <div>
          <h4 className="text-meta font-medium">To make it stronger</h4>
          <ul className="mt-1 list-disc pl-5 text-body text-muted-foreground">{f.improve.map((x, i) => <li key={i}>{x}</li>)}</ul>
        </div>
      ) : null}
      <div className="flex flex-col gap-2 rounded-control bg-muted p-4">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-meta font-medium">A stronger version, from your real experience</h4>
          <CopyButton text={f.better} />
        </div>
        <p className="whitespace-pre-wrap text-body">{f.better}</p>
        {f.issues.length ? (
          <p className="inline-flex items-start gap-1.5 text-meta text-warning">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 stroke-[1.5]" aria-hidden /> Check before using: {f.issues.flatMap((x) => x.reasons).join(" ")}
          </p>
        ) : null}
      </div>
    </Card>
  );
}
