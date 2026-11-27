import "server-only";
import type { z } from "zod";
import { env } from "@/lib/env";
import { checkQuota } from "@/lib/quota";
import { callAnthropic } from "./anthropic";
import { dbQuotaDeps, recordUsage } from "./metering";
import type { TaskName } from "./router";
import { runAI, type RunDeps } from "./run";
import type { AIRequest } from "./types";
import { callXai } from "./xai";

/** Production wiring for runAI. Tasks call this; nothing else touches a provider SDK (BUILD.md §19). */
export function defaultRunDeps(): RunDeps {
  return {
    checkQuota: (userId, task) => checkQuota(userId, task, dbQuotaDeps()),
    recordUsage,
    providers: { anthropic: callAnthropic, xai: callXai },
    xaiEnabled: env().XAI_ENABLED,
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

export { QuotaExceededError, AIOutputError, AIRefusalError } from "./errors";
