"use client";

import { Play } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";
import { Button } from "@/components/ui/button";
import { startDemoTask } from "./actions";

export function DemoTask() {
  const [task, setTask] = useState<TaskSnapshot | null>(null);
  const [pending, start] = useTransition();

  const run = () =>
    start(async () => {
      try {
        setTask(await startDemoTask());
      } catch {
        toast("Couldn't start the demo. Is the Inngest dev server running?");
      }
    });

  return (
    <div className="flex flex-col gap-4">
      <Button onClick={run} disabled={pending} className="self-start">
        <Play /> Run demo task
      </Button>
      {task ? <TaskProgress key={task.id} initial={task} onRetry={run} /> : null}
    </div>
  );
}
