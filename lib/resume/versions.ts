import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { atsScore } from "@/lib/scoring/ats-score";
import type { Database, Json } from "@/lib/supabase/database.types";
import { loadConfirmedVault } from "@/lib/vault/store";
import { checkProvenance } from "./provenance";
import { pageCount, renderPdf } from "./render";
import { provenanceSchema, resumeDocSchema, TEMPLATES, type Provenance, type ResumeDoc, type TemplateName } from "./schema";

type Client = SupabaseClient<Database>;

export type JobSnapshot = {
  title: string;
  company: string;
  country: string | null;
  req: Record<string, unknown> | null;
  skills?: string[];
  pinned?: string[];
  excluded?: string[];
  missing_requirements?: string[];
  removed?: string[];
  suggestion?: string | null;
  fixes_applied?: boolean;
  self_test_problems?: string[];
};

export type LoadedVersion = {
  id: string;
  userId: string;
  jobId: string | null;
  title: string;
  template: TemplateName;
  status: string;
  taskId: string | null;
  doc: ResumeDoc | null;
  provenance: Provenance;
  atsScore: number | null;
  scoreBefore: number | null;
  breakdown: unknown;
  critique: unknown;
  keywordCoverage: { covered: string[]; you_have: string[]; gaps: string[] } | null;
  pageCount: number | null;
  snapshot: JobSnapshot | null;
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
};

export async function loadVersion(supabase: Client, id: string): Promise<LoadedVersion | null> {
  const { data: v } = await supabase.from("resume_versions").select("*").eq("id", id).maybeSingle();
  if (!v) return null;
  const doc = resumeDocSchema.safeParse(v.doc);
  const prov = provenanceSchema.safeParse(v.provenance);
  return {
    id: v.id,
    userId: v.user_id,
    jobId: v.job_id,
    title: v.title ?? "Tailored resume",
    template: (TEMPLATES as readonly string[]).includes(v.template) ? (v.template as TemplateName) : "classic",
    status: v.status,
    taskId: v.task_id,
    doc: doc.success ? doc.data : null,
    provenance: prov.success ? prov.data : {},
    atsScore: v.ats_score === null ? null : Number(v.ats_score),
    scoreBefore: v.score_before === null ? null : Number(v.score_before),
    breakdown: v.score_breakdown,
    critique: v.critique,
    keywordCoverage: (v.keyword_coverage as LoadedVersion["keywordCoverage"]) ?? null,
    pageCount: v.page_count,
    snapshot: (v.job_snapshot as JobSnapshot | null) ?? null,
    parentId: v.parent_id,
    createdAt: v.created_at ?? "",
    updatedAt: v.updated_at,
  };
}

/**
 * Saves an edited document: re-checks provenance (the user's own edits count as approved), recomputes the
 * deterministic ATS score and the page count. Runs with the user's RLS client.
 */
export async function saveEditedDoc(supabase: Client, version: LoadedVersion, input: unknown, editedKeys: string[], template?: TemplateName) {
  const doc = resumeDocSchema.parse(input);
  if (!version.doc) throw new Error("version has no document yet");
  const vault = await loadConfirmedVault(supabase, version.userId);
  const checked = checkProvenance(doc, vault, { doc: version.doc, provenance: version.provenance, userEdited: new Set(editedKeys) });
  const tpl = template ?? version.template;
  const snapshot = version.snapshot;
  const ats = atsScore(checked.doc, { title: snapshot?.title ?? "", req: (snapshot?.req as never) ?? null, skills: snapshot?.skills }, { vaultSkills: [...vault.skills.map((s) => s.name), ...vault.projects.flatMap((p) => p.tech)] });
  const pages = await pageCount(await renderPdf(checked.doc, tpl));
  const breakdown = { ...((version.breakdown as Record<string, unknown> | null) ?? {}), after: ats.parts };
  const { error } = await supabase
    .from("resume_versions")
    .update({
      doc: checked.doc as unknown as Json,
      provenance: checked.provenance as unknown as Json,
      ats_score: ats.total,
      score_breakdown: breakdown as unknown as Json,
      keyword_coverage: ats.coverage as unknown as Json,
      page_count: pages,
      template: tpl,
    })
    .eq("id", version.id);
  if (error) throw new Error(`save version: ${error.message}`);
  return { doc: checked.doc, provenance: checked.provenance, ats, pages, removed: checked.removed };
}
