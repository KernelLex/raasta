import { ArrowRight, Briefcase, FileUp } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { Score } from "@/components/app/score";
import { DemandMini } from "@/components/insights/demand";
import { JobCard } from "@/components/jobs/job-card";
import { MatchProgress } from "@/components/jobs/match-progress";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { CLOSED, COLUMNS, STATUS_LABEL, followUpCutoff, type Status } from "@/lib/applications/statuses";
import { requireUser } from "@/lib/auth/roles";
import { formatDate } from "@/lib/format/date";
import { greetingName } from "@/lib/format/name";
import { loadDemand } from "@/lib/insights/store";
import { feedFiltersSchema, loadFeed } from "@/lib/jobs/feed";
import { pendingMatchTask } from "@/lib/jobs/match-task";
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

const linkCls = "inline-flex items-center gap-1 text-meta text-primary hover:underline";

export default async function DashboardPage() {
  const user = await requireUser();
  const supabase = await createClient();
  // Everything that doesn't need the vault or preferences starts alongside the resume score.
  const [{ score, draft, prefs, empty, prefsSaved }, feed, { data: followUps }, { data: apps }, matching] = await Promise.all([
    loadResumeScore(supabase, user.id),
    loadFeed(supabase, user.id, feedFiltersSchema.parse({}), 8),
    supabase
      .from("applications")
      .select("id, company, role, next_action_at, jobs(title, company)")
      .eq("user_id", user.id)
      .not("next_action_at", "is", null)
      .lte("next_action_at", followUpCutoff())
      .order("next_action_at")
      .limit(2),
    supabase.from("applications").select("id, status, applied_at, updated_at, company, role, jobs(title, company)").eq("user_id", user.id).order("updated_at", { ascending: false }),
    pendingMatchTask(supabase, user.id),
  ]);
  const top = prefsSaved ? feed : null;
  const demand = prefsSaved && prefs.target_titles.length && prefs.countries.length ? await loadDemand(supabase, { titles: prefs.target_titles, country: prefs.countries[0], city: prefs.cities[0], vault: draft }, 6) : [];
  const firstName = greetingName(draft.basics.full_name || user.fullName);

  const steps: { href: string; label: string }[] = [];
  for (const f of followUps ?? []) {
    const j = f.jobs as { title: string; company: string } | null;
    steps.push({ href: "/applications", label: `Follow up on ${j?.title ?? f.role} at ${j?.company ?? f.company}` });
  }
  if (!prefsSaved) steps.push({ href: "/settings#preferences", label: "Tell us what jobs you're looking for" });
  for (const m of checkMissingInfo(draft).items.slice(0, prefsSaved ? 3 : 2)) steps.push({ href: `/vault#${m.anchor}`, label: m.message });

  const stageCount = (key: Status | "closed") => (apps ?? []).filter((a) => (key === "closed" ? CLOSED.includes(a.status) : a.status === key)).length;
  const recent = (apps ?? []).slice(0, 4);

  return (
    <div className="flex flex-col gap-8">
      <h1 className="font-serif text-title font-medium">
        {greeting()}
        {firstName ? `, ${firstName}` : ""}
      </h1>

      {/* Wide screens (D-029): matches and applications in the main column; score, next steps and in-demand skills
          beside them. Small screens: score and next steps, then matches and applications, then skills. */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[auto_1fr] lg:items-start xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="flex min-w-0 flex-col gap-8 lg:col-start-2 lg:row-start-1">
          {empty ? (
            <Card>
              <CardTitle>Start with your resume</CardTitle>
              <CardDescription className="mt-1">Upload it once and we&apos;ll build your Career Vault from it.</CardDescription>
              <Link href="/onboarding" className={buttonVariants({ variant: "primary", className: "mt-5" })}>
                <FileUp /> Upload resume
              </Link>
            </Card>
          ) : (
            <Card className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-start">
              <Score value={score.total} label="Resume score" />
              <div className="flex max-w-sm flex-col gap-2">
                {score.fixes[0] ? <p className="text-body">{score.fixes[0].message}</p> : <p className="text-body text-muted-foreground">Nothing to fix right now.</p>}
                <Link href="/score" className={linkCls}>
                  See all fixes <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              </div>
            </Card>
          )}
          {steps.length ? (
            <section className="flex flex-col gap-3">
              <h2 className="text-section font-medium">Next steps</h2>
              <ul className="flex flex-col divide-y divide-border overflow-hidden rounded-card border border-border bg-card">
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

        <div className="flex min-w-0 flex-col gap-10 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <section className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-section font-medium">Top matches</h2>
              {top?.rows.length ? (
                <Link href="/jobs" className={linkCls}>
                  See all {top.total} <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              ) : null}
            </div>
            {matching ? <MatchProgress task={matching} /> : null}
            {top?.rows.length ? (
              <ul className="grid grid-cols-1 gap-3 2xl:grid-cols-2">
                {top.rows.map((r) => (
                  <JobCard key={r.job.id} job={r.job} score={r.score} state={r.state} breakdown={r.breakdown} />
                ))}
              </ul>
            ) : matching ? null : (
              <EmptyState icon={<Briefcase />} title={prefsSaved ? "We're gathering jobs for you. New ones show up here all day." : "Tell us what jobs you're looking for and your matches show up here."} />
            )}
          </section>

          <section className="flex flex-col gap-4">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-section font-medium">Your applications</h2>
              <Link href="/applications" className={linkCls}>
                Open tracker <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
            <div className="overflow-hidden rounded-card border border-border bg-card">
              <dl className="grid grid-cols-4 gap-x-2 gap-y-4 px-5 py-4 sm:grid-cols-7 sm:gap-x-4">
                {COLUMNS.map((c) => {
                  const n = stageCount(c.key);
                  return (
                    <div key={c.key} className="flex min-w-0 flex-col gap-0.5">
                      <dt className="truncate text-meta text-muted-foreground">{c.label}</dt>
                      <dd className={n ? "text-title font-medium tabular-nums" : "text-title font-medium tabular-nums text-muted-foreground"}>{n}</dd>
                    </div>
                  );
                })}
              </dl>
              {recent.length ? (
                <ul className="divide-y divide-border border-t border-border">
                  {recent.map((a) => {
                    const j = a.jobs as { title: string; company: string } | null;
                    return (
                      <li key={a.id}>
                        <Link href="/applications" className="flex items-center justify-between gap-4 px-5 py-3 text-body transition-colors hover:bg-muted">
                          <span className="min-w-0 truncate">
                            {j?.title ?? a.role ?? "Untitled role"} <span className="text-muted-foreground">at {j?.company ?? a.company ?? "unknown company"}</span>
                          </span>
                          <span className="shrink-0 text-meta text-muted-foreground">
                            {STATUS_LABEL[a.status]} · {formatDate(a.applied_at ?? a.updated_at)}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="border-t border-border px-5 py-4 text-body text-muted-foreground">
                  Jobs you apply to are tracked here, with the exact resume you sent. Open a job and choose Prepare application to start.
                </p>
              )}
            </div>
          </section>
        </div>

        {demand[0] ? (
          <section className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-start-2">
            <div className="flex items-baseline justify-between gap-4">
              <h2 className="text-section font-medium">Skills employers ask for</h2>
              <Link href="/insights" className={linkCls}>
                Insights <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </div>
            <Card className="p-5">
              <DemandMini view={demand[0]} />
            </Card>
          </section>
        ) : null}
      </div>
    </div>
  );
}
