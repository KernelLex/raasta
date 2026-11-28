import { ArrowRight, Briefcase, FileUp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { JobCard } from "@/components/jobs/job-card";
import { Score } from "@/components/app/score";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { followUpCutoff } from "@/lib/applications/statuses";
import { requireUser } from "@/lib/auth/roles";
import { feedFiltersSchema, loadFeed } from "@/lib/jobs/feed";
import { loadResumeScore } from "@/lib/scoring/load";
import { createClient } from "@/lib/supabase/server";
import { checkMissingInfo } from "@/lib/vault/missing-info";

export const metadata: Metadata = { title: "Dashboard" };

function greeting(now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" }).format(now));
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default async function DashboardPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { score, draft, empty, prefsSaved } = await loadResumeScore(supabase, user.id);
  const top = prefsSaved ? await loadFeed(supabase, user.id, feedFiltersSchema.parse({}), 5) : null;
  const firstName = (draft.basics.full_name || user.fullName || "").split(" ")[0];

  const { data: followUps } = await supabase
    .from("applications")
    .select("id, company, role, next_action_at, jobs(title, company)")
    .eq("user_id", user.id)
    .not("next_action_at", "is", null)
    .lte("next_action_at", followUpCutoff())
    .order("next_action_at")
    .limit(2);
  const steps: { href: string; label: string }[] = [];
  for (const f of followUps ?? []) {
    const j = f.jobs as { title: string; company: string } | null;
    steps.push({ href: "/applications", label: `Follow up on ${j?.title ?? f.role} at ${j?.company ?? f.company}` });
  }
  if (!prefsSaved) steps.push({ href: "/settings#preferences", label: "Tell us what jobs you're looking for" });
  for (const m of checkMissingInfo(draft).items.slice(0, prefsSaved ? 3 : 2)) steps.push({ href: `/vault#${m.anchor}`, label: m.message });

  return (
    <div className="flex flex-col gap-10">
      <h1 className="font-serif text-title font-medium">
        {greeting()}
        {firstName ? `, ${firstName}` : ""}
      </h1>

      {/* At most three blocks (§3A.4): score, matches, next steps */}
      {empty ? (
        <Card>
          <CardTitle>Start with your resume</CardTitle>
          <CardDescription className="mt-1">Upload it once and we&apos;ll build your Career Vault from it.</CardDescription>
          <Link href="/onboarding" className={buttonVariants({ variant: "primary", className: "mt-5" })}>
            <FileUp /> Upload resume
          </Link>
        </Card>
      ) : (
        <Card className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
          <Score value={score.total} label="Resume score" />
          <div className="flex max-w-sm flex-col gap-2">
            {score.fixes[0] ? <p className="text-body">{score.fixes[0].message}</p> : <p className="text-body text-muted-foreground">Nothing to fix right now.</p>}
            <Link href="/score" className="inline-flex items-center gap-1 text-meta text-primary hover:underline">
              See all fixes <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
        </Card>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-section font-medium">Top matches</h2>
          {top?.rows.length ? (
            <Link href="/jobs" className="inline-flex items-center gap-1 text-meta text-primary hover:underline">
              See all {top.total} <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ) : null}
        </div>
        {top?.rows.length ? (
          <ul className="flex flex-col gap-2">
            {top.rows.map((r) => (
              <JobCard key={r.job.id} job={r.job} score={r.score} state={r.state} />
            ))}
          </ul>
        ) : (
          <EmptyState icon={<Briefcase />} title="We're gathering jobs for you. New ones show up here all day." />
        )}
      </section>

      {steps.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-section font-medium">Next steps</h2>
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
            {steps.map((s) => (
              <li key={s.href + s.label}>
                <Link href={s.href} className="flex items-center justify-between gap-4 px-5 py-3.5 text-body transition-colors hover:bg-muted">
                  {s.label}
                  <ArrowRight className="size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
