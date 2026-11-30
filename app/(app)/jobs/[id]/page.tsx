import { AlertTriangle, ArrowLeft, Check, ExternalLink, FileText, MessagesSquare, Minus, Plus, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Score } from "@/components/app/score";
import { payLabel, placeLabel, timeAgo } from "@/components/jobs/job-card";
import { MatchExplanation } from "@/components/jobs/match-explanation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Progress } from "@/components/ui/progress";
import { matchExplainSchema } from "@/lib/ai/tasks/job-match-explain";
import { requireUser } from "@/lib/auth/roles";
import { isVerified } from "@/lib/jobs/feed";
import { fitAdvice } from "@/lib/jobs/fit";
import type { MatchBreakdown } from "@/lib/jobs/match";
import { createClient } from "@/lib/supabase/server";
import { reportScam, setMatchState } from "../actions";

export const metadata: Metadata = { title: "Job" };

const TYPE_LABEL: Record<string, string> = { full_time: "Full-time", intern: "Internship", contract: "Contract", part_time: "Part-time" };

/** Jobs from job APIs must credit and link back to their source (Himalayas, Remote OK terms); harvested posts link to the post (D-024). */
const CREDITED = new Set(["Himalayas", "Remote OK"]);
function sourceCredit(raw: unknown): { name: string; link: string | null; credit: boolean } | null {
  const r = (raw ?? {}) as { attribution?: unknown; link?: unknown; post?: unknown };
  if (typeof r.attribution !== "string") return null;
  const link = typeof r.link === "string" ? r.link : typeof r.post === "string" ? r.post : null;
  return { name: r.attribution, link: link && /^https:\/\//.test(link) ? link : null, credit: CREDITED.has(r.attribution) };
}

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: job }, { data: match }, { data: versions }] = await Promise.all([
    supabase.from("jobs").select("*").eq("id", id).maybeSingle(),
    supabase.from("job_matches").select("score, breakdown, explanation, state").eq("user_id", user.id).eq("job_id", id).maybeSingle(),
    supabase.from("resume_versions").select("id, ats_score, status, created_at").eq("user_id", user.id).eq("job_id", id).order("created_at", { ascending: false }).limit(3),
  ]);
  const { data: application } = await supabase.from("applications").select("status, applied_at").eq("user_id", user.id).eq("job_id", id).maybeSingle();
  const latestVersion = versions?.find((v) => v.status === "ready");
  if (!job) notFound();
  if (match?.state === "new") await supabase.from("job_matches").update({ state: "seen" }).eq("user_id", user.id).eq("job_id", id);

  const breakdown = match?.breakdown as unknown as MatchBreakdown | undefined;
  const advice = match && breakdown ? fitAdvice(Number(match.score), breakdown) : null;
  const cached = matchExplainSchema.safeParse(match?.explanation);
  const req = (job.req ?? null) as { must_have_skills?: string[]; responsibilities?: string[] } | null;
  const pay = payLabel(job);
  const scamReasons = Array.isArray(job.scam_reasons) ? job.scam_reasons.filter((r): r is string => typeof r === "string") : [];
  const via = sourceCredit(job.raw);

  return (
    <div className={`mx-auto flex flex-col gap-8 ${match && breakdown ? "" : "max-w-[820px]"}`}>
      <Link href="/jobs" className="inline-flex items-center gap-1.5 self-start text-meta text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4 stroke-[1.5]" aria-hidden /> All jobs
      </Link>

      {/* Wide screens: the job on the left, the match breakdown beside it (sticky). Small screens: header, match, details. */}
      <div className={match && breakdown ? "grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr] lg:items-start xl:grid-cols-[minmax(0,1fr)_420px]" : "flex flex-col gap-8"}>
      <header className="flex min-w-0 flex-col gap-3 lg:col-start-1">
        <h1 className="font-serif text-title font-medium">{job.title}</h1>
        <p className="text-body text-muted-foreground">{[job.company, placeLabel(job), timeAgo(job.posted_at ?? job.first_seen_at)].filter(Boolean).join(" · ")}</p>
        <div className="flex flex-wrap gap-1.5">
          {isVerified(job) ? (
            <Chip tone="positive">
              <Check /> Verified: {job.apply_priority === 3 ? <>from {job.company}&apos;s own job board</> : <>the apply link is on {job.company}&apos;s own site</>}
            </Chip>
          ) : job.verification === "likely_scam" ? (
            <Chip tone="danger">
              <AlertTriangle /> Likely scam
            </Chip>
          ) : job.verification === "suspicious" ? (
            <Chip tone="warning">
              <AlertTriangle /> Check before applying
            </Chip>
          ) : (
            <Chip>Unverified</Chip>
          )}
          {job.employment_type ? <Chip>{TYPE_LABEL[job.employment_type] ?? job.employment_type}</Chip> : null}
          {pay ? <Chip>{pay}{job.salary_source === "estimated" ? " (estimate)" : ""}</Chip> : null}
          {job.seen_count > 1 ? <Chip>Posted in {job.seen_count} places</Chip> : null}
        </div>
        {!isVerified(job) && scamReasons.length ? (
          <ul className="flex flex-col gap-0.5 text-meta text-warning">
            {scamReasons.map((r) => (
              <li key={r}>• {r}</li>
            ))}
          </ul>
        ) : null}
        {via ? (
          <p className="text-meta text-muted-foreground">
            {via.credit ? "Listed on " : "Found on "}
            {via.link ? (
              <a href={via.link} target="_blank" rel="noreferrer" className="text-primary underline-offset-2 hover:underline">
                {via.name}
              </a>
            ) : (
              via.name
            )}
            {via.credit ? null : ". Check the details with the employer before you apply."}
          </p>
        ) : null}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {/* One primary action: the Application Kit (BUILD.md §12.1). */}
          <Link href={`/jobs/${id}/apply`} className={buttonVariants({ variant: "primary" })}>
            <Sparkles /> {application?.status === "applied" ? "Your application" : "Prepare application"}
          </Link>
          {latestVersion ? (
            <Link href={`/tailor/${latestVersion.id}`} className={buttonVariants({ variant: "ghost" })}>
              <FileText /> Resume (ATS {latestVersion.ats_score})
            </Link>
          ) : (
            <Link href={`/tailor/new?job=${id}`} className={buttonVariants({ variant: "ghost" })}>
              <FileText /> Tailor my resume
            </Link>
          )}
          <Link href={`/jobs/${id}/prep`} className={buttonVariants({ variant: "ghost" })}>
            <MessagesSquare /> Interview prep
          </Link>
          {job.apply_url ? (
            <a href={job.apply_url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "secondary" })}>
              Open original <ExternalLink className="size-4" aria-hidden />
            </a>
          ) : null}
          {match ? (
            <>
              <form action={setMatchState.bind(null, id, match.state === "saved" ? "seen" : "saved")}>
                <Button type="submit" variant="secondary">
                  {match.state === "saved" ? "Saved" : "Save"}
                </Button>
              </form>
              <form action={setMatchState.bind(null, id, "hidden")}>
                <Button type="submit" variant="ghost">
                  Hide
                </Button>
              </form>
            </>
          ) : null}
        </div>
      </header>

      {match && breakdown ? (
        <aside className="lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1">
        <Card className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <Score value={Number(match.score)} label="Match" />
            <p className="max-w-xs text-meta text-muted-foreground">Our estimate from your vault and preferences. The parts below add up to the score.</p>
          </div>
          <ul className="flex flex-col gap-3">
            {breakdown.components.map((c) => (
              <li key={c.key} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-meta">
                  <span>{c.label}</span>
                  <span className="text-muted-foreground tabular-nums">
                    {c.points} / {Math.round(c.weight * 100)}
                  </span>
                </div>
                <Progress value={(100 * c.points) / (c.weight * 100)} label={c.label} />
              </li>
            ))}
          </ul>
          {breakdown.matched_skills.length + breakdown.missing_must_haves.length + breakdown.missing_nice.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {breakdown.matched_skills.map((s) => (
                <Chip key={`m-${s}`} tone="positive"><Check /> {s}</Chip>
              ))}
              {breakdown.missing_must_haves.map((s) => (
                <Chip key={`r-${s}`} tone="warning"><Plus /> {s}</Chip>
              ))}
              {breakdown.missing_nice.map((s) => (
                <Chip key={`n-${s}`}><Minus /> {s}</Chip>
              ))}
            </div>
          ) : null}
          {advice ? (
          <div className="flex flex-col gap-2 border-t border-border pt-5">
            <p className="text-body font-medium">How to fit this job best</p>
            <p className="text-body text-muted-foreground">{advice.summary}</p>
            {advice.reframe.length ? (
              <p className="text-meta text-muted-foreground">
                <span className="text-primary">Raasta reframes:</span> {advice.reframe.join(", ")}.{" "}
                {latestVersion ? "Your tailored resume already names them." : (
                  <Link href={`/tailor/new?job=${id}`} className="text-primary underline-offset-2 hover:underline">
                    Make the tailored resume
                  </Link>
                )}
              </p>
            ) : null}
            {advice.focus.length ? (
              <p className="text-meta text-muted-foreground">
                <span className="font-medium text-foreground">Focus on:</span> {advice.focus.join(", ")}.{" "}
                <Link href="/insights" className="text-primary underline-offset-2 hover:underline">
                  Free ways to learn them
                </Link>
              </p>
            ) : null}
          </div>
          ) : null}
          <div className="border-t border-border pt-5">
            <p className="mb-2 text-body font-medium">Why this match</p>
            <MatchExplanation jobId={id} initial={cached.success ? { ok: true, explanation: cached.data } : null} />
          </div>
        </Card>
        </aside>
      ) : null}

      <div className="flex min-w-0 flex-col gap-8 lg:col-start-1">

      {req?.must_have_skills?.length || req?.responsibilities?.length ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-section font-medium">At a glance</h2>
          {req.must_have_skills?.length ? <p className="text-body"><span className="text-muted-foreground">Asks for:</span> {req.must_have_skills.join(", ")}</p> : null}
          {req.responsibilities?.length ? (
            <ul className="flex flex-col gap-1 text-body">
              {req.responsibilities.map((r) => (
                <li key={r}>• {r}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {job.description ? (
        <section className="flex flex-col gap-3">
          <h2 className="text-section font-medium">Full description</h2>
          {/* Open by default: it fills the job's column. Very wide screens set it in two columns to keep lines readable. */}
          <div className="whitespace-pre-wrap text-body text-muted-foreground 2xl:columns-2 2xl:gap-10">{job.description}</div>
        </section>
      ) : null}

      {match ? (
        <form action={reportScam} className="flex flex-wrap items-center gap-2 border-t border-border pt-6 text-meta text-muted-foreground">
          <AlertTriangle className="size-4 stroke-[1.5]" aria-hidden />
          <span>Something off about this job?</span>
          <input type="hidden" name="jobId" value={id} />
          <select name="reason" aria-label="Reason" className="h-8 rounded-control border border-input bg-card px-2 text-meta">
            <option value="asks_for_money">Asks for money</option>
            <option value="fake_company">Fake company</option>
            <option value="personal_details">Asks for ID or bank details</option>
            <option value="misleading">Misleading</option>
            <option value="other">Other</option>
          </select>
          <Button type="submit" size="sm" variant="destructive">
            Report
          </Button>
        </form>
      ) : null}
      </div>
      </div>
    </div>
  );
}
