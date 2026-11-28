"use server";

import { z } from "zod";
import { EVENTS, inngest } from "@/inngest/client";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { requireUser } from "@/lib/auth/roles";
import { classifyJobUrl } from "@/lib/jobs/external-url";
import { checkQuota } from "@/lib/quota";
import { createTask } from "@/lib/tasks";

const schema = z.union([z.object({ url: z.string().trim().min(8).max(2000) }), z.object({ text: z.string().trim().min(100, "Paste the whole job description.").max(30_000) })]);

export type AddJobResult = { ok: true; task: { id: string; status: string; progress: number; message: string } } | { ok: false; error: string };

export async function startAddJob(input: { url?: string; text?: string }): Promise<AddJobResult> {
  const user = await requireUser();
  const parsed = schema.safeParse(input.url ? { url: input.url } : { text: input.text ?? "" });
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Paste a link or the job description." };

  if ("url" in parsed.data) {
    const kind = classifyJobUrl(parsed.data.url);
    if (kind.kind === "invalid") return { ok: false, error: "That doesn't look like a web link." };
    if (kind.kind === "banned") return { ok: false, error: "We don't read LinkedIn, Indeed, Naukri or Glassdoor pages. Copy the job description from the page and paste it below instead." };
  }
  try {
    await checkQuota(user.id, "url" in parsed.data ? "external_job_fetch" : "external_job_parse", dbQuotaDeps());
  } catch (err) {
    if (err instanceof QuotaExceededError) return { ok: false, error: err.userMessage };
    throw err;
  }
  const taskId = await createTask(user.id, "add_external_job", "Starting…");
  await inngest.send({ name: EVENTS.externalJobRequested, data: { userId: user.id, taskId, ...parsed.data } });
  return { ok: true, task: { id: taskId, status: "queued", progress: 0, message: "Starting…" } };
}
