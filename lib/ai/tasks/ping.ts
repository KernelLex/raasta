import { z } from "zod";
import type { RunDeps } from "../run";
import { runAI } from "../run";

/** Phase 0 smoke test: proves the provider, structured output, metering and quota path end to end. */
export const pingSchema = z.object({
  ok: z.boolean(),
  echo: z.string(),
});

export const PING_SYSTEM = "You are a health check. Reply in the requested JSON shape. Set ok to true and echo the user's word exactly.";

export function runPing(word: string, userId: string | null, deps: RunDeps, task: "ping" | "ping_grok" = "ping") {
  return runAI(
    {
      task,
      userId,
      schema: pingSchema,
      request: { system: PING_SYSTEM, messages: [{ role: "user", content: `Word: ${word}` }] },
    },
    deps,
  );
}
