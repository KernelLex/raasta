"use server";

import { EVENTS, inngest } from "@/inngest/client";
import { requireUser } from "@/lib/auth/roles";
import { createTask } from "@/lib/tasks";

/** Starts the demo Inngest pipeline so the Realtime progress bar can be checked. */
export async function startDemoTask() {
  const user = await requireUser();
  const taskId = await createTask(user.id, "demo_progress", "Queued");
  await inngest.send({ name: EVENTS.demoProgress, data: { taskId } });
  return { id: taskId, status: "queued", progress: 0, message: "Queued" };
}
