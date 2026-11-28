import { z } from "zod";
import { fail, withExtension } from "@/lib/extension/auth";
import { renderPdf } from "@/lib/resume/render";
import { unverifiedKeys } from "@/lib/resume/schema";
import { loadVersion } from "@/lib/resume/versions";

/** The tailored PDF the extension attaches to the form. Owner only; blocked while anything is unverified (§10.4). */
export const GET = withExtension<{ versionId: string }>(async ({ db, userId }, { versionId }) => {
  if (!z.uuid().safeParse(versionId).success) return fail("Not found", 404);
  const version = await loadVersion(db, versionId);
  if (!version || version.userId !== userId || !version.doc || version.status !== "ready") return fail("Not found", 404);
  if (unverifiedKeys(version.provenance).length) return fail("Approve or edit the highlighted points in Raasta first.", 409);
  const bytes = await renderPdf(version.doc, version.template);
  const name = `${version.doc.basics.name || "Resume"} - ${version.snapshot?.company ?? "Resume"}`.replace(/[^\w .-]+/g, "").trim();
  return new Response(Buffer.from(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}.pdf"`, "cache-control": "private, no-store" },
  });
});
