import { NextResponse } from "next/server";
import { z } from "zod";
import { coverLetterDocSchema, letterReady } from "@/lib/letters/core";
import { renderLetterDocx, renderLetterPdf } from "@/lib/letters/render";
import { letterHeader } from "@/lib/letters/store";
import { createClient } from "@/lib/supabase/server";

/** Cover letter download (owner only, RLS). Blocked while a flagged fact isn't approved or edited (§14/E1). */
export async function GET(_request: Request, { params }: { params: Promise<{ docId: string; format: string }> }) {
  const { docId, format } = await params;
  if ((format !== "pdf" && format !== "docx") || !z.uuid().safeParse(docId).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const { data: row } = await supabase.from("generated_docs").select("content, job_id, type").eq("id", docId).eq("type", "cover_letter").maybeSingle();
  const doc = coverLetterDocSchema.safeParse(row?.content);
  if (!row || !doc.success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!letterReady(doc.data)) return NextResponse.json({ error: "Check the highlighted lines first." }, { status: 409 });
  const header = await letterHeader(supabase, auth.user.id, row.job_id, doc.data);
  const bytes = format === "pdf" ? await renderLetterPdf(doc.data, header) : await renderLetterDocx(doc.data, header);
  const name = `${header.name || "Cover letter"} - Cover letter - ${header.company}`.replace(/[^\w .-]+/g, "").trim();
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "content-type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="${name}.${format}"`,
      "cache-control": "private, no-store",
    },
  });
}
