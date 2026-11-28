"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition, type ReactNode } from "react";
import type { StartFitResult } from "@/app/(app)/insights/actions";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";
import { Button } from "@/components/ui/button";

/** Starts a background task, shows live progress, refreshes the page when it's done. */
export function TaskRunner({ action, label, icon, primary }: { action: () => Promise<StartFitResult>; label: string; icon: ReactNode; primary?: boolean }) {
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
      const res = await action();
      if (res.ok) setTask(res.task);
      else setError(res.error);
    });

  if (task) return <TaskProgress initial={task} onDone={onDone} onRetry={run} />;
  return (
    <div className="flex flex-col gap-2">
      <Button variant={primary ? "primary" : "secondary"} onClick={run} disabled={pending} className="self-start">
        {icon} {label}
      </Button>
      {error ? <p className="text-meta text-destructive">{error}</p> : null}
    </div>
  );
}
