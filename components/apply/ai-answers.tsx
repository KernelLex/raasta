"use client";

import { AlertTriangle, Sparkles } from "lucide-react";
import { useState, useTransition } from "react";
import { askQuestion, generateAnswers } from "@/app/(app)/jobs/[id]/apply/actions";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Input } from "@/components/ui/field";
import type { DraftedAnswer } from "@/lib/ai/tasks/application-answers";

/** AI-drafted answers to open questions, from your vault only. Edit before you paste. */
export function AiAnswers({ jobId, company, title, initial }: { jobId: string; company: string; title: string; initial: DraftedAnswer[] }) {
  const [answers, setAnswers] = useState(initial);
  const [question, setQuestion] = useState("");
  const [notice, setNotice] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [pending, start] = useTransition();

  const run = (fn: () => ReturnType<typeof askQuestion>) =>
    start(async () => {
      setNotice(null);
      const res = await fn();
      if (res.ok) {
        setAnswers(res.answers);
        setQuestion("");
      } else setNotice({ text: res.error, tone: res.sensitive || "standardKey" in res ? "info" : "error" });
    });

  return (
    <div className="flex flex-col gap-4">
      {answers.length === 0 ? (
        <Button variant="secondary" className="self-start" disabled={pending} onClick={() => run(() => generateAnswers(jobId, company, title))}>
          <Sparkles /> {pending ? "Writing…" : "Draft answers for this job"}
        </Button>
      ) : (
        <ul className="flex flex-col gap-3">
          {answers.map((a) => (
            <li key={a.question} className="flex flex-col gap-2 rounded-card border border-border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <p className="text-body font-medium">{a.question}</p>
                <CopyButton text={a.answer} />
              </div>
              <p className="whitespace-pre-wrap text-body text-muted-foreground">{a.answer}</p>
              {a.status === "check" ? (
                <p className="flex items-center gap-1.5 text-meta text-warning">
                  <AlertTriangle className="size-3.5 stroke-[1.5]" aria-hidden /> Check before using: {a.reasons.join(". ")}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2">
        <p className="text-meta text-muted-foreground">The form asks something else? Paste the question:</p>
        <div className="flex gap-2">
          <Input aria-label="Another question" placeholder="e.g. Describe a time you solved a hard bug" value={question} onChange={(e) => setQuestion(e.target.value)} />
          <Button variant="secondary" disabled={pending || question.trim().length < 5} onClick={() => run(() => askQuestion(jobId, question))}>
            {pending ? "…" : "Answer"}
          </Button>
        </div>
        {notice ? <p className={notice.tone === "error" ? "text-meta text-destructive" : "text-meta text-warning"} role="status">{notice.text}</p> : null}
      </div>
    </div>
  );
}
