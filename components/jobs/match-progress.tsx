"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";

/** "Finding jobs that fit you" while a rematch runs; the page reloads its list when it's done. */
export function MatchProgress({ task }: { task: TaskSnapshot }) {
  const router = useRouter();
  const onDone = useCallback(() => router.refresh(), [router]);
  return (
    <div className="flex flex-col gap-3 rounded-card border border-border bg-card p-5">
      <div>
        <p className="text-body font-medium">Finding jobs that fit you</p>
        <p className="text-meta text-muted-foreground">We&apos;re scoring every open job against your vault and preferences. It takes about a minute, and this list updates by itself.</p>
      </div>
      <TaskProgress key={task.id} initial={task} onDone={onDone} />
    </div>
  );
}
