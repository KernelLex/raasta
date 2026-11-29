import "server-only";
import type { z } from "zod";
import { env } from "@/lib/env";
import { checkQuota } from "@/lib/quota";
import { callAnthropic } from "./anthropic";
import { callGroq } from "./groq";
import { dbQuotaDeps, recordUsage } from "./metering";
import type { TaskName } from "./router";
import { runAI, type RunDeps } from "./run";
import type { AIRequest } from "./types";
import { callXai } from "./xai";

/** Production wiring for runAI. Tasks call this; nothing else touches a provider SDK (BUILD.md §19). */
export function defaultRunDeps(): RunDeps {
  const e = env();
  return {
    checkQuota: (userId, task) => checkQuota(userId, task, dbQuotaDeps()),
    recordUsage,
    // Groq only when its key exists (D-024): harvester tasks then have no route and the posts wait.
    providers: { anthropic: callAnthropic, xai: callXai, ...(e.GROQ_API_KEY ? { groq: callGroq } : {}) },
    xaiEnabled: e.XAI_ENABLED,
    now: () => Date.now(),
  };
}

export function ai<S extends z.ZodType | undefined = undefined>(args: {
  task: TaskName;
  userId: string | null;
  request: AIRequest;
  schema?: S;
}) {
  return runAI(args, defaultRunDeps());
}

export { QuotaExceededError, AIOutputError, AIRefusalError, ProviderDisabledError } from "./errors";
