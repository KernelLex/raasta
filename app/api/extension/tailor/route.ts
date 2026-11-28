import { fail, json, readBody, withExtension } from "@/lib/extension/auth";
import { tailorInput } from "@/lib/extension/contract";
import { startTailorFor } from "@/lib/resume/start";

/** "Tailor now" from the side panel: same pipeline as the web app (BUILD.md §10.3). */
export const POST = withExtension(async ({ db, userId, request }) => {
  const body = await readBody(request, tailorInput);
  if (!body.ok) return body.response;
  const res = await startTailorFor(db, userId, { jobId: body.data.jobId, template: "classic" });
  return res.ok ? json({ taskId: res.taskId, versionId: res.versionId }) : fail(res.error, 422);
});
