"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { startAddJob } from "@/app/(app)/jobs/new/actions";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/utils";

/** Paste a link or the job text (BUILD.md §9.6). */
export function AddJobForm() {
  const router = useRouter();
  const [mode, setMode] = useState<"url" | "text">("url");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [task, setTask] = useState<TaskSnapshot | null>(null);
  const [pending, start] = useTransition();

  const onDone = useCallback((t: TaskSnapshot) => {
    const jobId = (t.result as { jobId?: string } | null)?.jobId;
    if (jobId) router.push(`/jobs/${jobId}`);
  }, [router]);

  const submit = () =>
    start(async () => {
      setError(null);
      const res = await startAddJob(mode === "url" ? { url } : { text });
      if (res.ok) setTask(res.task);
      else {
        setError(res.error);
        if (/paste it below|paste the job/i.test(res.error)) setMode("text");
      }
    });

  if (task) {
    return (
      <div className="rounded-card border border-border bg-card p-6">
        <p className="mb-4 text-body font-medium">Adding the job</p>
        <TaskProgress initial={task} onDone={onDone} onRetry={() => setTask(null)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div role="tablist" aria-label="How to add" className="inline-flex self-start rounded-control border border-border bg-card p-1">
        {(["url", "text"] as const).map((m) => (
          <button key={m} role="tab" type="button" aria-selected={mode === m} onClick={() => setMode(m)} className={cn("h-8 rounded-[8px] px-3 text-meta", mode === m ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}>
            {m === "url" ? "Paste a link" : "Paste the job text"}
          </button>
        ))}
      </div>
      {mode === "url" ? (
        <Field id="job-url" label="Job link" hint="Company careers pages, Greenhouse, Lever and Ashby links work best. For LinkedIn or Naukri, paste the text instead.">
          <Input id="job-url" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
        </Field>
      ) : (
        <Field id="job-text" label="Job description" hint="Copy everything from the job post: title, company, requirements.">
          <Textarea id="job-text" className="min-h-60" value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
      )}
      {error ? <p className="text-meta text-destructive" role="alert">{error}</p> : null}
      <Button variant="primary" onClick={submit} disabled={pending || (mode === "url" ? !url.trim() : text.trim().length < 100)} className="self-start">
        {pending ? "Starting…" : "Add job"}
      </Button>
    </div>
  );
}
