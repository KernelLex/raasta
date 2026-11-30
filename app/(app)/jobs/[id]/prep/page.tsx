import { ArrowLeft, Building2, ListChecks } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { TaskRunner } from "@/components/insights/task-runner";
import { IntelBrief } from "@/components/interview/intel-brief";
import { Practice } from "@/components/interview/practice";
import { PrepView } from "@/components/interview/prep-view";
import type { InterviewPrep } from "@/lib/ai/tasks/interview-prep";
import { requireUser } from "@/lib/auth/roles";
import { cachedIntel, type PracticeDoc } from "@/lib/interview/store";
import { createClient } from "@/lib/supabase/server";
import { startInterviewTask } from "./actions";

export const metadata: Metadata = { title: "Interview prep" };

/** Company intel + interview prep + practice for one job (BUILD.md §14/E3). */
export default async function PrepPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ q?: string }> }) {
  const [{ id }, { q }] = await Promise.all([params, searchParams]);
  const user = await requireUser();
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("id, title, company").eq("id", id).maybeSingle();
  if (!job) notFound();
  const [intel, { data: prepRow }, { data: practiceRows }] = await Promise.all([
    cachedIntel(supabase, job.company),
    supabase.from("generated_docs").select("content, created_at").eq("user_id", user.id).eq("job_id", id).eq("type", "interview_prep").limit(1).maybeSingle(),
    supabase.from("generated_docs").select("content").eq("user_id", user.id).eq("job_id", id).eq("type", "interview_practice").order("created_at", { ascending: false }).limit(5),
  ]);
  const prep = (prepRow?.content as { prep?: InterviewPrep } | null)?.prep ?? null;
  const questions = prep?.questions.map((x) => x.question) ?? [];
  const picked = q !== undefined && questions[Number(q)] ? questions[Number(q)] : "";

  return (
    <div className="flex flex-col gap-12">
      <Link href={`/jobs/${id}`} className="inline-flex items-center gap-1.5 self-start text-meta text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4 stroke-[1.5]" aria-hidden /> Back to the job
      </Link>
      <PageHeader title="Interview prep" description={`${job.title} at ${job.company}. What to expect, what to practise, and stories from your own experience.`} />

      {/* Wide screens: what to know (brief, prep) on the left, practice on the right. */}
      <div className="grid grid-cols-1 gap-12 xl:grid-cols-2 xl:items-start">
      <div className="flex min-w-0 flex-col gap-12">
      <section className="flex flex-col gap-5" aria-labelledby="intel-h">
        <h2 id="intel-h" className="text-section font-medium">About {job.company}</h2>
        {intel ? <IntelBrief intel={intel} /> : <p className="text-body text-muted-foreground">A short brief from public sources: what they do, recent news, how they interview. Every point links to where it came from.</p>}
        <TaskRunner action={startInterviewTask.bind(null, id, "intel")} label={intel ? "Refresh the brief" : `Research ${job.company}`} icon={<Building2 />} />
      </section>

      <section className="flex flex-col gap-5" aria-labelledby="prep-h">
        <h2 id="prep-h" className="text-section font-medium">Your prep</h2>
        <TaskRunner action={startInterviewTask.bind(null, id, "prep")} label={prep ? "Prepare again" : "Prepare me for this interview"} icon={<ListChecks />} primary={!prep} />
        {prep ? <PrepView prep={prep} jobId={id} /> : null}
      </section>

      </div>
      <section id="practice" className="flex min-w-0 scroll-mt-8 flex-col gap-5" aria-labelledby="practice-h">
        <h2 id="practice-h" className="text-section font-medium">Practise an answer</h2>
        <Practice key={picked} jobId={id} questions={questions} initialQuestion={picked} history={(practiceRows ?? []).map((r) => r.content as PracticeDoc)} primary={Boolean(prep)} />
      </section>
      </div>
    </div>
  );
}
