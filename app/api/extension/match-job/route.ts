import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { fail, json, readBody, withExtension } from "@/lib/extension/auth";
import { matchJobInput } from "@/lib/extension/contract";
import { matchJob } from "@/lib/extension/server";
import { ExternalJobError } from "@/lib/jobs/external";

/** Application page → job + resume versions + profile (BUILD.md §12.3 step 1). */
export const POST = withExtension(async ({ db, userId, request }) => {
  const body = await readBody(request, matchJobInput);
  if (!body.ok) return body.response;
  try {
    return json(await matchJob(db, userId, body.data, defaultRunDeps()));
  } catch (err) {
    if (err instanceof ExternalJobError) return fail(err.userMessage, 422);
    if (err instanceof QuotaExceededError) return fail(err.userMessage, 429);
    throw err;
  }
});
