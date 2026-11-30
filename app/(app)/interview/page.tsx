import { MessagesSquare } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Chip } from "@/components/ui/chip";
import { STATUS_LABEL, type Status } from "@/lib/applications/statuses";
import { requireUser } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Interviews" };

/** Interviews coming up (from the tracker) and the prep you've made (BUILD.md §14/E3). */
export default async function InterviewPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: apps }, { data: preps }] = await Promise.all([
    supabase.from("applications").select("job_id, status, next_action_at, jobs(title, company)").eq("user_id", user.id).in("status", ["assessment", "interview", "offer"]).not("job_id", "is", null).order("updated_at", { ascending: false }),
    supabase.from("generated_docs").select("job_id, created_at, jobs(title, company)").eq("user_id", user.id).eq("type", "interview_prep").order("created_at", { ascending: false }).limit(20),
  ]);
  const rows = new Map<string, { title: string; company: string; status: string | null; prepped: boolean }>();
  for (const a of apps ?? []) {
    const j = a.jobs as { title: string; company: string } | null;
    if (a.job_id && j) rows.set(a.job_id, { ...j, status: a.status, prepped: false });
  }
  for (const p of preps ?? []) {
    const j = p.jobs as { title: string; company: string } | null;
    if (!p.job_id || !j) continue;
    const r = rows.get(p.job_id);
    rows.set(p.job_id, { ...j, status: r?.status ?? null, prepped: true });
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Interviews" description="Your upcoming interviews and the prep for each one." />
      {rows.size === 0 ? (
        <EmptyState icon={<MessagesSquare />} title="No interviews yet. When an application moves to Interview, its prep shows up here." action={<Link href="/applications" className="text-body text-primary hover:underline">Open your tracker</Link>} />
      ) : (
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          {[...rows].map(([jobId, r]) => (
            <li key={jobId} className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-border bg-card px-5 py-4">
              <div className="min-w-0">
                <p className="truncate text-body font-medium">{r.title}</p>
                <p className="text-meta text-muted-foreground">{r.company}</p>
              </div>
              <div className="flex items-center gap-3">
                {r.status ? <Chip>{STATUS_LABEL[r.status as Status]}</Chip> : null}
                <Link href={`/jobs/${jobId}/prep`} className="text-meta text-primary hover:underline">
                  {r.prepped ? "Open prep" : "Start prep"}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
