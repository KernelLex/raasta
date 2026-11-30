"use client";

import { Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { startTailor } from "@/app/(app)/tailor/actions";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";
import { Button } from "@/components/ui/button";
import { TEMPLATES, type TemplateName } from "@/lib/resume/schema";
import { cn } from "@/lib/utils";

type Item = { id: string; kind: "experience" | "project"; title: string; subtitle: string; suggested: boolean };
type Choice = "auto" | "pin" | "exclude";

const TEMPLATE_INFO: Record<TemplateName, { name: string; line: string }> = {
  classic: { name: "Classic", line: "Serif, ruled headings. Safe everywhere." },
  modern: { name: "Modern", line: "Clean sans-serif with quiet headings." },
  compact: { name: "Compact", line: "Fits more on one page." },
};

/** Before generating: pin or leave out vault items, pick a template (BUILD.md §10.3 step 2, §10.5). */
export function TailorSetup({ jobId, items }: { jobId: string; items: Item[] }) {
  const router = useRouter();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [template, setTemplate] = useState<TemplateName>("classic");
  const [job, setJob] = useState<{ versionId: string; task: TaskSnapshot } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const onDone = useCallback(() => {
    if (job) router.push(`/tailor/${job.versionId}`);
  }, [job, router]);

  const go = () =>
    start(async () => {
      setError(null);
      const pinned = Object.entries(choices).filter(([, c]) => c === "pin").map(([id]) => id);
      const excluded = Object.entries(choices).filter(([, c]) => c === "exclude").map(([id]) => id);
      const res = await startTailor({ jobId, template, pinned, excluded });
      if (res.ok) setJob({ versionId: res.versionId, task: res.task });
      else setError(res.error);
    });

  if (job) {
    return (
      <div className="rounded-card border border-border bg-card p-6">
        <p className="mb-1 text-body font-medium">Making your resume</p>
        <p className="mb-4 text-meta text-muted-foreground">This takes about a minute. Every point is checked against your vault.</p>
        <TaskProgress initial={job.task} onDone={onDone} onRetry={() => setJob(null)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-10">
      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-section font-medium">What to include</h2>
          <p className="text-meta text-muted-foreground">We pick the most relevant items. Change any you like.</p>
        </div>
        <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
          {items.map((it) => {
            const c = choices[it.id] ?? "auto";
            return (
              <li key={it.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                <div className="min-w-0">
                  <p className="truncate text-body font-medium">{it.title}</p>
                  <p className="truncate text-meta text-muted-foreground">
                    {it.subtitle}
                    {c === "auto" && it.suggested ? " · likely included" : ""}
                  </p>
                </div>
                <div role="radiogroup" aria-label={`Include ${it.title}`} className="inline-flex rounded-control border border-border p-0.5">
                  {(["auto", "pin", "exclude"] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      role="radio"
                      aria-checked={c === opt}
                      onClick={() => setChoices((x) => ({ ...x, [it.id]: opt }))}
                      className={cn("h-7 rounded-[8px] px-2.5 text-meta", c === opt ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:text-foreground")}
                    >
                      {opt === "auto" ? "Auto" : opt === "pin" ? "Always include" : "Leave out"}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="flex flex-col gap-3">
        <h2 className="text-section font-medium">Template</h2>
        <div role="radiogroup" aria-label="Template" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {TEMPLATES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={template === t}
              onClick={() => setTemplate(t)}
              className={cn("rounded-card border bg-card p-4 text-left transition-colors", template === t ? "border-primary" : "border-border hover:bg-muted")}
            >
              <p className={cn("text-body font-medium", t === "classic" && "font-serif")}>{TEMPLATE_INFO[t].name}</p>
              <p className="text-meta text-muted-foreground">{TEMPLATE_INFO[t].line}</p>
            </button>
          ))}
        </div>
        <p className="text-meta text-muted-foreground">All three are one column with standard headings, so hiring systems read them cleanly.</p>
      </section>

      <div className="flex flex-col gap-2">
        <Button variant="primary" onClick={go} disabled={pending} className="self-start">
          <Sparkles /> {pending ? "Starting…" : "Make my resume"}
        </Button>
        {error ? <p className="text-meta text-destructive">{error}</p> : null}
      </div>
    </div>
  );
}
