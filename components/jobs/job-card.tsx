import { AlertTriangle, Bookmark, Check, EyeOff } from "lucide-react";
import Link from "next/link";
import { setMatchState } from "@/app/(app)/jobs/actions";
import { Chip } from "@/components/ui/chip";
import { isVerified, type FeedJob } from "@/lib/jobs/feed";
import { fitAdvice } from "@/lib/jobs/fit";
import type { MatchBreakdown } from "@/lib/jobs/match";
import { formatSalary } from "@/lib/preferences/schema";
import { cn } from "@/lib/utils";

export function timeAgo(iso: string | null): string {
  if (!iso) return "";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "1d ago";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return months === 1 ? "1 month ago" : `${months} months ago`;
}

export function placeLabel(j: Pick<FeedJob, "city" | "country" | "remote">): string {
  if (j.remote === "remote") return j.city ? `Remote · ${j.city}` : "Remote";
  const place = j.city ?? j.country ?? "";
  return j.remote === "hybrid" ? `Hybrid · ${place}` : place;
}

export function payLabel(j: Pick<FeedJob, "salary_min" | "salary_max" | "salary_currency" | "salary_period">): string | null {
  const v = j.salary_max ?? j.salary_min;
  if (!v || !j.salary_currency || (j.salary_period && j.salary_period !== "year")) return null;
  if (j.salary_min && j.salary_max && j.salary_min !== j.salary_max && j.salary_currency === "INR") {
    return `${formatSalary(j.salary_min, "INR").replace(" LPA", "")}–${formatSalary(j.salary_max, "INR")}`;
  }
  return formatSalary(v, j.salary_currency);
}

function MatchRing({ score }: { score: number }) {
  const r = 15;
  const c = 2 * Math.PI * r;
  const tone = score >= 70 ? "stroke-primary" : score >= 50 ? "stroke-warning" : "stroke-muted-foreground";
  return (
    <div className="relative size-11 shrink-0" aria-label={`${score}% match`}>
      <svg viewBox="0 0 36 36" className="size-11 -rotate-90" aria-hidden>
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="2.5" className="stroke-muted" />
        <circle cx="18" cy="18" r={r} fill="none" strokeWidth="2.5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)} className={tone} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-meta font-medium tabular-nums">{score}</span>
    </div>
  );
}

/** Job card per §3A.4: logo · title · one meta line · match % · up to 3 chips. Save/Hide on hover. */
export function JobCard({ job, score, state, isNew, breakdown }: { job: FeedJob; score: number; state: string; isNew?: boolean; breakdown?: MatchBreakdown }) {
  const pay = payLabel(job);
  const advice = breakdown ? fitAdvice(score, breakdown) : null;
  return (
    <li className="group relative">
      <Link href={`/jobs/${job.id}`} className="flex items-start gap-4 rounded-card border border-border bg-card p-4 pr-5 transition-colors hover:bg-muted">
        <div className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-control bg-muted text-meta font-medium text-muted-foreground" aria-hidden>
          {job.company.charAt(0).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-body font-medium">{job.title}</p>
          <p className="truncate text-meta text-muted-foreground">
            {[job.company, placeLabel(job), timeAgo(job.posted_at ?? job.first_seen_at)].filter(Boolean).join(" · ")}
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {isVerified(job) ? (
              <Chip tone="positive">
                <Check /> Verified
              </Chip>
            ) : job.verification === "likely_scam" ? (
              <Chip tone="danger">
                <AlertTriangle /> Likely scam
              </Chip>
            ) : (
              <Chip>Unverified</Chip>
            )}
            {isNew ? <Chip tone="warning">New</Chip> : job.seen_count > 1 ? <Chip>Posted in {job.seen_count} places</Chip> : null}
            {pay ? <Chip>{pay}</Chip> : job.employment_type === "intern" ? <Chip>Internship</Chip> : null}
          </div>
          {advice && (advice.reframe.length || advice.focus.length) ? (
            <p className="mt-2 truncate text-meta text-muted-foreground">
              {advice.reframe.length ? <span className="text-primary">Raasta reframes {advice.reframe.join(", ")}</span> : null}
              {advice.reframe.length && advice.focus.length ? " · " : null}
              {advice.focus.length ? <>Focus on {advice.focus.join(", ")}</> : null}
            </p>
          ) : null}
        </div>
        <MatchRing score={score} />
      </Link>
      <div className={cn("absolute bottom-3 right-4 flex gap-1 opacity-100 transition-opacity md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100", state === "saved" && "md:opacity-100")}>
        <form action={setMatchState.bind(null, job.id, state === "saved" ? "seen" : "saved")}>
          <button type="submit" aria-label={state === "saved" ? "Unsave" : "Save"} title={state === "saved" ? "Unsave" : "Save"} className="inline-flex size-7 items-center justify-center rounded-control text-muted-foreground hover:bg-card hover:text-foreground">
            <Bookmark className={cn("size-4 stroke-[1.5]", state === "saved" && "fill-current text-primary")} />
          </button>
        </form>
        <form action={setMatchState.bind(null, job.id, "hidden")}>
          <button type="submit" aria-label="Hide" title="Hide" className="inline-flex size-7 items-center justify-center rounded-control text-muted-foreground hover:bg-card hover:text-foreground">
            <EyeOff className="size-4 stroke-[1.5]" />
          </button>
        </form>
      </div>
    </li>
  );
}
