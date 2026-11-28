import { logApplication } from "@/lib/applications/store";
import { fail, json, readBody, withExtension } from "@/lib/extension/auth";
import { appliedInput } from "@/lib/extension/contract";
import { visibleJob } from "@/lib/extension/server";

/** The user submitted the form themselves; the extension saw the confirmation (BUILD.md §12.3 step 5). */
export const POST = withExtension(async ({ db, userId, request }) => {
  const body = await readBody(request, appliedInput);
  if (!body.ok) return body.response;
  const { jobId, versionId } = body.data;
  if (!(await visibleJob(db, userId, jobId))) return fail("Not found", 404);
  if (versionId) {
    const { data: v } = await db.from("resume_versions").select("id").eq("id", versionId).eq("user_id", userId).eq("job_id", jobId).maybeSingle();
    if (!v) return fail("Not found", 404);
  }
  const applicationId = await logApplication(db, userId, { jobId, versionId, status: "applied", via: "extension" });
  return json({ applicationId });
});
