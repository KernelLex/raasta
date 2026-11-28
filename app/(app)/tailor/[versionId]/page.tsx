import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { TailorEditor } from "@/components/tailor/tailor-editor";
import { TailorWaiting } from "@/components/tailor/tailor-waiting";
import { critiqueSchema } from "@/lib/ai/tasks/recruiter-critique";
import { requireUser } from "@/lib/auth/roles";
import { loadVersion } from "@/lib/resume/versions";
import { createClient } from "@/lib/supabase/server";
import { loadVaultDraft } from "@/lib/vault/store";
import { FileText } from "lucide-react";

export const metadata: Metadata = { title: "Tailored resume" };

export default async function TailorVersionPage({ params }: { params: Promise<{ versionId: string }> }) {
  const { versionId } = await params;
  const user = await requireUser();
  const supabase = await createClient();
  const v = await loadVersion(supabase, versionId);
  if (!v) notFound();

  if (v.status === "generating" && v.taskId) {
    const { data: task } = await supabase.from("tasks").select("id, status, progress, message").eq("id", v.taskId).single();
    if (task && task.status !== "failed") return <TailorWaiting task={task} />;
  }
  if (v.status === "failed" || !v.doc) {
    return (
      <div className="mx-auto max-w-[680px]">
        <PageHeader title={v.title} />
        <EmptyState icon={<FileText />} title="This one didn't finish. You can start again from the job." action={v.jobId ? <Link href={`/tailor/new?job=${v.jobId}`} className="text-body text-primary hover:underline">Try again</Link> : undefined} />
      </div>
    );
  }

  const vault = await loadVaultDraft(supabase, user.id);
  const sources: Record<string, string> = {};
  for (const x of [...vault.experiences, ...vault.projects]) for (const b of x.bullets) if (b.id) sources[b.id] = b.text;
  const critique = critiqueSchema.safeParse(v.critique);

  return (
    <div data-wide className="flex flex-col gap-6">
      <Link href={v.jobId ? `/jobs/${v.jobId}` : "/resumes"} className="inline-flex items-center gap-1.5 self-start text-meta text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4 stroke-[1.5]" aria-hidden /> {v.jobId ? "Back to the job" : "All resumes"}
      </Link>
      <PageHeader title={v.title} description="Every point comes from your vault. Edit anything; the score and preview update as you go." />
      <TailorEditor
        versionId={v.id}
        initialDoc={v.doc}
        initialProvenance={v.provenance}
        initialTemplate={v.template}
        scoreBefore={v.scoreBefore}
        initialScore={v.atsScore}
        initialCoverage={v.keywordCoverage}
        initialPages={v.pageCount}
        critique={critique.success ? critique.data : null}
        missingRequirements={v.snapshot?.missing_requirements ?? []}
        suggestion={v.snapshot?.suggestion ?? null}
        sources={sources}
        jobId={v.jobId}
      />
    </div>
  );
}
