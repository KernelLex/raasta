import { ArrowLeft, Check, Download, FileText, ShieldCheck, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AiAnswers } from "@/components/apply/ai-answers";
import { ApplyLauncher } from "@/components/apply/apply-launcher";
import { CoverLetter } from "@/components/apply/cover-letter";
import { Outreach } from "@/components/apply/outreach";
import { StandardAnswers } from "@/components/apply/standard-answers";
import { PageHeader } from "@/components/app/page-header";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import type { DraftedAnswer } from "@/lib/ai/tasks/application-answers";
import { loadDefaults, standardAnswers } from "@/lib/applications/store";
import { STATUS_LABEL, type Status } from "@/lib/applications/statuses";
import { requireUser } from "@/lib/auth/roles";
import { coldEmailDocSchema, coverLetterDocSchema, linkedinNoteDocSchema } from "@/lib/letters/core";
import { provenanceSchema, unverifiedKeys } from "@/lib/resume/schema";
import { createClient } from "@/lib/supabase/server";
import { loadVaultDraft } from "@/lib/vault/store";

export const metadata: Metadata = { title: "Application kit" };

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="flex items-center gap-3 text-section font-medium">
        <span className="inline-flex size-7 items-center justify-center rounded-chip bg-muted text-meta tabular-nums">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Application Kit (BUILD.md §12.1): tailored resume + answers + open the real apply page + log it. */
export default async function ApplyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: job }, { data: versions }, { data: app }, { data: answersDoc }, defaults, vault, { data: letters }] = await Promise.all([
    supabase.from("jobs").select("id, title, company, apply_url").eq("id", id).maybeSingle(),
    supabase.from("resume_versions").select("id, ats_score, score_before, provenance, status").eq("user_id", user.id).eq("job_id", id).eq("status", "ready").order("created_at", { ascending: false }).limit(1),
    supabase.from("applications").select("status, applied_at").eq("user_id", user.id).eq("job_id", id).maybeSingle(),
    supabase.from("generated_docs").select("content").eq("user_id", user.id).eq("job_id", id).eq("type", "application_answers").order("created_at", { ascending: false }).limit(1).maybeSingle(),
    loadDefaults(supabase, user.id),
    loadVaultDraft(supabase, user.id),
    supabase.from("generated_docs").select("id, type, content, created_at").eq("user_id", user.id).eq("job_id", id).in("type", ["cover_letter", "cold_email", "linkedin_note"]).order("created_at", { ascending: false }),
  ]);
  const latest = <T,>(type: string, schema: { safeParse: (x: unknown) => { success: boolean; data?: T } }) => {
    const row = letters?.find((l) => l.type === type);
    const parsed = row ? schema.safeParse(row.content) : null;
    return row && parsed?.success ? { id: row.id, content: parsed.data as T } : null;
  };
  const coverLetter = latest("cover_letter", coverLetterDocSchema);
  const coldEmail = latest("cold_email", coldEmailDocSchema);
  const linkedinNote = latest("linkedin_note", linkedinNoteDocSchema);
  if (!job) notFound();
  const version = versions?.[0] ?? null;
  const prov = provenanceSchema.safeParse(version?.provenance);
  const needsReview = prov.success ? unverifiedKeys(prov.data).length : 0;
  const drafted = ((answersDoc?.content as { answers?: DraftedAnswer[] } | null)?.answers ?? []) as DraftedAnswer[];

  return (
    <div className="flex flex-col gap-10">
      <Link href={`/jobs/${id}`} className="inline-flex items-center gap-1.5 self-start text-meta text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4 stroke-[1.5]" aria-hidden /> Back to the job
      </Link>
      <div className="flex flex-col gap-2">
        <PageHeader title="Your application kit" description={`${job.title} at ${job.company}. Everything you need, in one place. You submit the form yourself.`} />
        {app ? <Chip tone={app.status === "applied" ? "positive" : "neutral"} className="-mt-6 self-start">{app.status === "applied" ? <Check /> : null} {STATUS_LABEL[app.status as Status]}</Chip> : null}
      </div>

      {/* Wide screens: steps 1–2 on the left, 3–5 on the right. */}
      <div className="grid grid-cols-1 gap-10 xl:grid-cols-2 xl:items-start">
      <div className="flex min-w-0 flex-col gap-10">
      <Step n={1} title="Your resume for this job">
        {version ? (
          <Card className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-body font-medium">Tailored resume</p>
              <p className="text-meta text-muted-foreground tabular-nums">ATS score {version.score_before ?? "–"} → {version.ats_score ?? "–"}{needsReview ? ` · ${needsReview} point${needsReview > 1 ? "s" : ""} to check first` : ""}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {needsReview ? (
                <Link href={`/tailor/${version.id}`} className={buttonVariants({ variant: "secondary" })}>Review it</Link>
              ) : (
                <>
                  <a href={`/api/render/${version.id}/pdf`} className={buttonVariants({ variant: "secondary" })}><Download /> PDF</a>
                  <a href={`/api/render/${version.id}/docx`} className={buttonVariants({ variant: "ghost" })}>Word</a>
                  <Link href={`/tailor/${version.id}`} className={buttonVariants({ variant: "ghost" })}><FileText /> Edit</Link>
                </>
              )}
            </div>
          </Card>
        ) : (
          <Card className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-body">You don&apos;t have a resume tailored for this job yet.</p>
            <Link href={`/tailor/new?job=${id}`} className={buttonVariants({ variant: "secondary" })}><Sparkles /> Tailor my resume</Link>
          </Card>
        )}
      </Step>

      <Step n={2} title="Cover letter">
        <CoverLetter key={coverLetter ? `${coverLetter.id}:${JSON.stringify(coverLetter.content)}` : "none"} jobId={id} doc={coverLetter} />
      </Step>

      </div>
      <div className="flex min-w-0 flex-col gap-10">
      <Step n={3} title="Answers for the form">
        <StandardAnswers rows={standardAnswers(defaults, vault)} defaults={defaults} />
        <AiAnswers jobId={id} company={job.company} title={job.title} initial={drafted} />
        <p className="flex items-start gap-2 text-meta text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 stroke-[1.5]" aria-hidden />
          Questions about gender, caste, religion, disability, veteran status, age or legal declarations are yours to answer. We never fill them in.
        </p>
      </Step>

      <Step n={4} title="Apply">
        <ApplyLauncher jobId={id} versionId={version?.id ?? null} applyUrl={job.apply_url} alreadyApplied={app?.status === "applied"} />
      </Step>

      <Step n={5} title="Reach out (optional)">
        <Outreach key={`${coldEmail ? JSON.stringify(coldEmail.content) : "-"}:${linkedinNote ? JSON.stringify(linkedinNote.content) : "-"}`} jobId={id} email={coldEmail} note={linkedinNote} />
      </Step>
      </div>
      </div>
    </div>
  );
}
