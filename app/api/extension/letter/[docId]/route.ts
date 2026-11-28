import { z } from "zod";
import { fail, withExtension } from "@/lib/extension/auth";
import { coverLetterDocSchema, letterReady } from "@/lib/letters/core";
import { renderLetterPdf } from "@/lib/letters/render";
import { letterHeader } from "@/lib/letters/store";

/** The cover letter PDF the extension attaches (owner only; blocked while anything is left to check). */
export const GET = withExtension<{ docId: string }>(async ({ db, userId }, { docId }) => {
  if (!z.uuid().safeParse(docId).success) return fail("Not found", 404);
  const { data: row } = await db.from("generated_docs").select("content, job_id").eq("id", docId).eq("user_id", userId).eq("type", "cover_letter").maybeSingle();
  const doc = coverLetterDocSchema.safeParse(row?.content);
  if (!row || !doc.success) return fail("Not found", 404);
  if (!letterReady(doc.data)) return fail("Check the highlighted lines in Raasta first.", 409);
  const header = await letterHeader(db, userId, row.job_id, doc.data);
  const bytes = await renderLetterPdf(doc.data, header);
  const name = `${header.name || "Cover letter"} - Cover letter - ${header.company}`.replace(/[^\w .-]+/g, "").trim();
  return new Response(Buffer.from(bytes), { headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}.pdf"`, "cache-control": "private, no-store" } });
});
