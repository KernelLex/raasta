import { Columns3 } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { AddManual } from "@/components/applications/add-manual";
import { Board, type BoardCard } from "@/components/applications/board";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import type { Status } from "@/lib/applications/statuses";
import { requireUser } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Applications" };

export default async function ApplicationsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("applications")
    .select("id, status, applied_at, next_action_at, notes, company, role, job_url, job_id, resume_version_id, jobs(title, company, apply_url), resume_versions(ats_score)")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false });

  const cards: BoardCard[] = (data ?? []).map((a) => {
    const job = a.jobs as {
      title: string;
      company: string;
      apply_url: string | null;
    } | null;
    const version = a.resume_versions as { ats_score: number | null } | null;
    return {
      id: a.id,
      status: a.status as Status,
      company: job?.company ?? a.company ?? "",
      role: job?.title ?? a.role ?? "",
      appliedAt: a.applied_at,
      versionId: a.resume_version_id,
      atsScore: version?.ats_score === null || version?.ats_score === undefined ? null : Number(version.ats_score),
      nextActionAt: a.next_action_at,
      notes: a.notes ?? "",
      jobId: a.job_id,
      jobUrl: job?.apply_url ?? a.job_url ?? null,
    };
  });

  return (
    <div data-wide className="flex flex-col gap-6">
      <PageHeader title="Applications" description="Every application, and the exact resume you sent with it." action={<AddManual />} />
      {cards.length === 0 ? (
        <EmptyState
          icon={<Columns3 />}
          title="Nothing tracked yet. Apply to a job and it lands here."
          action={
            <Link href="/jobs" className="text-body text-primary hover:underline">
              Browse jobs
            </Link>
          }
        />
      ) : (
        <Board initial={cards} />
      )}
    </div>
  );
}
