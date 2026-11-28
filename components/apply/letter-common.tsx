"use client";

import { AlertTriangle, Check } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { approveLetterAction, startLetters } from "@/app/(app)/jobs/[id]/apply/actions";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";
import { Button } from "@/components/ui/button";
import { TONE_LABEL, TONES, type LetterIssue, type Tone } from "@/lib/letters/core";
import { cn } from "@/lib/utils";

/** Tone picker: three quiet chips. */
export function TonePicker({ value, onChange }: { value: Tone; onChange: (t: Tone) => void }) {
  return (
    <div role="radiogroup" aria-label="Tone" className="flex gap-1.5">
      {TONES.map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={value === t}
          onClick={() => onChange(t)}
          className={cn("h-8 rounded-chip border px-3 text-meta transition-colors", value === t ? "border-primary bg-primary/10 text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground")}
        >
          {TONE_LABEL[t]}
        </button>
      ))}
    </div>
  );
}

/** Starts writing (Inngest task) and shows live progress; refreshes the page when done. */
export function useLetterTask(jobId: string) {
  const router = useRouter();
  const [task, setTask] = useState<TaskSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const onDone = useCallback(() => {
    setTask(null);
    router.refresh();
  }, [router]);
  const run = (kind: "cover_letter" | "outreach", tone: Tone, noteLimit?: number) =>
    start(async () => {
      setError(null);
      const res = await startLetters({ jobId, kind, tone, noteLimit });
      if (res.ok) setTask(res.task);
      else setError(res.error);
    });
  const progress = task ? <TaskProgress initial={task} onDone={onDone} onRetry={() => setTask(null)} /> : null;
  return { run, progress, pending, error };
}

/** Lines the vault check couldn't confirm, with "It's true" (D-014 rules, as for resume bullets). */
export function LetterIssues({ docId, issues, approved }: { docId: string; issues: LetterIssue[]; approved: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!issues.length) return null;
  if (approved)
    return (
      <p className="inline-flex items-center gap-1.5 text-meta text-muted-foreground">
        <Check className="size-3.5 stroke-[1.5] text-primary" aria-hidden /> You confirmed these details.
      </p>
    );
  return (
    <div className="flex flex-col gap-2 rounded-control border border-warning/40 bg-warning/5 p-3" role="note">
      <p className="inline-flex items-center gap-1.5 text-meta font-medium text-warning">
        <AlertTriangle className="size-3.5 stroke-[1.5]" aria-hidden /> Check these before you send it
      </p>
      <ul className="flex flex-col gap-1 text-meta text-muted-foreground">
        {issues.map((i) => (
          <li key={i.part}>
            {i.part}: {i.reasons.join(" ")}
          </li>
        ))}
      </ul>
      <p className="text-meta text-muted-foreground">Edit the text, or confirm it&apos;s true.</p>
      <Button
        size="sm"
        variant="secondary"
        className="self-start"
        disabled={pending}
        onClick={() =>
          start(async () => {
            await approveLetterAction(docId);
            router.refresh();
          })
        }
      >
        It&apos;s true, approve
      </Button>
    </div>
  );
}
