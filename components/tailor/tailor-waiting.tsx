"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";

/** Shown while a version is still generating (e.g. after a page refresh). */
export function TailorWaiting({ task }: { task: TaskSnapshot }) {
  const router = useRouter();
  const onDone = useCallback(() => router.refresh(), [router]);
  return (
    <div className="mx-auto max-w-[680px] rounded-card border border-border bg-card p-6">
      <p className="mb-4 text-body font-medium">Making your resume</p>
      <TaskProgress initial={task} onDone={onDone} />
    </div>
  );
}
