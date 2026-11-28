import { NextResponse, type NextRequest } from "next/server";
import { renderDocx, renderPdf } from "@/lib/resume/render";
import { TEMPLATES, unverifiedKeys, type TemplateName } from "@/lib/resume/schema";
import { loadVersion } from "@/lib/resume/versions";
import { createClient } from "@/lib/supabase/server";

/**
 * Owner-only resume files (BUILD.md §5, §7 storage rules). Rendered from the saved document so the file
 * always matches what the editor shows. Downloads are blocked while any bullet is unverified (§10.4);
 * the inline preview always works.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ versionId: string; format: string }> }) {
  const { versionId, format } = await params;
  if (format !== "pdf" && format !== "docx") return NextResponse.json({ error: "Unknown format" }, { status: 404 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error: "Sign in first" }, { status: 401 });

  // RLS: only the owner can read the row.
  const version = await loadVersion(supabase, versionId);
  if (!version?.doc) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const preview = request.nextUrl.searchParams.get("inline") === "1" && format === "pdf";
  const pending = unverifiedKeys(version.provenance);
  if (!preview && pending.length) {
    return NextResponse.json({ error: "Approve or edit the highlighted points first.", unverified: pending }, { status: 409 });
  }

  const t = request.nextUrl.searchParams.get("template");
  const template: TemplateName = t && (TEMPLATES as readonly string[]).includes(t) ? (t as TemplateName) : version.template;
  const bytes = format === "pdf" ? await renderPdf(version.doc, template) : await renderDocx(version.doc, template);
  const name = `${version.doc.basics.name || "Resume"} - ${version.snapshot?.company ?? "Resume"}`.replace(/[^\w .-]+/g, "").trim();

  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "content-type": format === "pdf" ? "application/pdf" : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `${preview ? "inline" : "attachment"}; filename="${name}.${format}"`,
      "cache-control": "private, no-store",
    },
  });
}
