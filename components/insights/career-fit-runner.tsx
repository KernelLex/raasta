"use client";

import { Compass } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { startCareerFit } from "@/app/(app)/insights/actions";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";
import { Button } from "@/components/ui/button";

export function CareerFitRunner({ hasResult }: { hasResult: boolean }) {
  const router = useRouter();
  const [task, setTask] = useState<TaskSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const onDone = useCallback(() => {
    setTask(null);
    router.refresh();
  }, [router]);

  const run = () =>
    start(async () => {
      setError(null);
      const res = await startCareerFit();
      if (res.ok) setTask(res.task);
      else setError(res.error);
    });

  if (task) return <TaskProgress initial={task} onDone={onDone} onRetry={run} />;
  return (
    <div className="flex flex-col gap-2">
      <Button variant={hasResult ? "secondary" : "primary"} onClick={run} disabled={pending} className="self-start">
        <Compass /> {hasResult ? "Refresh" : "Find roles that fit me"}
      </Button>
      {error ? <p className="text-meta text-destructive">{error}</p> : null}
    </div>
  );
}
