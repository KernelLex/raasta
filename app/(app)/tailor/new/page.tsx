import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { TailorSetup } from "@/components/tailor/tailor-setup";
import { requireUser } from "@/lib/auth/roles";
import { selectCandidates } from "@/lib/resume/select";
import { createClient } from "@/lib/supabase/server";
import { formatPartialDate } from "@/lib/vault/draft";
import { loadConfirmedVault } from "@/lib/vault/store";
import { FileText } from "lucide-react";

export const metadata: Metadata = { title: "Tailor your resume" };

export default async function TailorNewPage({ searchParams }: { searchParams: Promise<{ job?: string }> }) {
  const { job: jobId } = await searchParams;
  const user = await requireUser();
  const supabase = await createClient();
  if (!jobId) notFound();
  const [{ data: job }, vault] = await Promise.all([supabase.from("jobs").select("id, title, company, req").eq("id", jobId).maybeSingle(), loadConfirmedVault(supabase, user.id)]);
  if (!job) notFound();

  if (vault.experiences.length + vault.projects.length === 0) {
    return (
      <div className="mx-auto max-w-[680px]">
        <PageHeader title="Tailor your resume" />
        <EmptyState icon={<FileText />} title="Add some experience or projects to your vault first. Every tailored resume is built only from it." action={<Link href="/onboarding" className="text-body text-primary hover:underline">Add your resume</Link>} />
      </div>
    );
  }

  const sel = selectCandidates(vault, { title: job.title, req: (job.req as never) ?? null });
  const suggested = new Set([...sel.experiences, ...sel.projects].map((x) => x.id));
  const items = [
    ...vault.experiences.map((e) => ({ id: e.id!, kind: "experience" as const, title: `${e.title}, ${e.company}`, subtitle: [formatPartialDate(e.start), e.is_current ? "Present" : formatPartialDate(e.end)].filter(Boolean).join(" – ") || "Experience", suggested: suggested.has(e.id!) })),
    ...vault.projects.map((p) => ({ id: p.id!, kind: "project" as const, title: p.name, subtitle: p.tech.slice(0, 5).join(", ") || "Project", suggested: suggested.has(p.id!) })),
  ];

  return (
    <div className="mx-auto max-w-[760px]">
      <PageHeader title="Tailor your resume" description={`For ${job.title} at ${job.company}. We only use what's in your vault. Nothing is made up.`} />
      <TailorSetup jobId={job.id} items={items} />
    </div>
  );
}
