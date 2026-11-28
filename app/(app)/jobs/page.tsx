import { Briefcase, Sparkles } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { JobCard } from "@/components/jobs/job-card";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { requireUser } from "@/lib/auth/roles";
import { feedFiltersSchema, loadFeed } from "@/lib/jobs/feed";
import { loadPreferences } from "@/lib/preferences/store";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Jobs" };

const selectCls = "h-9 rounded-control border border-input bg-card px-2.5 text-meta text-foreground";

export default async function JobsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const user = await requireUser();
  const raw = await searchParams;
  const f = feedFiltersSchema.parse(raw);
  const supabase = await createClient();
  const [{ prefs, saved }, { data: profile }] = await Promise.all([
    loadPreferences(supabase, user.id),
    supabase.from("profiles").select("last_seen_feed_at").eq("id", user.id).single(),
  ]);

  if (!saved) {
    return (
      <>
        <PageHeader title="Jobs" />
        <EmptyState icon={<Briefcase />} title="Tell us what you're looking for and we'll match jobs to you." action={<Link href="/settings#preferences" className="text-body text-primary hover:underline">Set your preferences</Link>} />
      </>
    );
  }

  const { rows, total, hasMore } = await loadFeed(supabase, user.id, f);
  const lastSeen = profile?.last_seen_feed_at ? new Date(profile.last_seen_feed_at).getTime() : null;
  const isNew = (iso: string | null) => lastSeen !== null && iso !== null && new Date(iso).getTime() > lastSeen;
  const newCount = rows.filter((r) => isNew(r.job.first_seen_at)).length;
  // "New since your last visit" is relative to the previous visit (BUILD.md §9.5).
  if (!f.page) await supabase.from("profiles").update({ last_seen_feed_at: new Date().toISOString() }).eq("id", user.id);

  const keep = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...raw, ...extra })) if (v) p.set(k, v);
    return `/jobs?${p}`;
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={f.saved ? "Saved jobs" : "Jobs"}
        description="Matched to your vault and preferences. New jobs arrive every day."
        action={<Link href="/jobs/new" className={buttonVariants({ variant: "secondary" })}>Add a job</Link>}
      />

      {newCount > 0 && !f.saved ? (
        <p className="flex items-center gap-2 rounded-card bg-warning/12 px-4 py-2.5 text-body text-warning">
          <Sparkles className="size-4 stroke-[1.5]" aria-hidden /> {newCount} new since your last visit
        </p>
      ) : null}

      <form className="flex flex-col gap-3" action="/jobs">
        <div className="flex flex-wrap items-center gap-2">
          <Input name="q" defaultValue={f.q} placeholder="Search title or company" aria-label="Search" className="h-9 w-56 text-meta" />
          <select name="setup" defaultValue={f.setup ?? ""} aria-label="Work setup" className={selectCls}>
            <option value="">Any setup</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="onsite">On-site</option>
          </select>
          <select name="min" defaultValue={f.min ? String(f.min) : ""} aria-label="Minimum match" className={selectCls}>
            <option value="">Any match</option>
            <option value="50">50%+</option>
            <option value="65">65%+</option>
            <option value="80">80%+</option>
          </select>
          <select name="sort" defaultValue={f.sort ?? "match"} aria-label="Sort" className={selectCls}>
            <option value="match">Best match</option>
            <option value="recent">Newest</option>
            <option value="hot">Posted in most places</option>
          </select>
          <Button type="submit" size="sm" variant="secondary">
            Apply
          </Button>
        </div>
        <details className="group">
          <summary className="cursor-pointer text-meta text-muted-foreground hover:text-foreground">More filters</summary>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <select name="city" defaultValue={f.city ?? ""} aria-label="City" className={selectCls}>
              <option value="">Any city</option>
              {prefs.cities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <select name="days" defaultValue={f.days ? String(f.days) : ""} aria-label="Posted within" className={selectCls}>
              <option value="">Any time</option>
              <option value="3">Last 3 days</option>
              <option value="7">Last week</option>
              <option value="30">Last month</option>
            </select>
            <select name="type" defaultValue={f.type ?? ""} aria-label="Employment type" className={selectCls}>
              <option value="">Any type</option>
              <option value="full_time">Full-time</option>
              <option value="intern">Internship</option>
              <option value="contract">Contract</option>
            </select>
            <select name="ats" defaultValue={f.ats ?? ""} aria-label="Source" className={selectCls}>
              <option value="">Any source</option>
              <option value="greenhouse">Greenhouse</option>
              <option value="lever">Lever</option>
              <option value="ashby">Ashby</option>
            </select>
            <label className="flex items-center gap-1.5 text-meta">
              <input type="checkbox" name="pay" value="1" defaultChecked={Boolean(f.pay)} className="accent-[var(--primary)]" /> Pay shown
            </label>
            <label className="flex items-center gap-1.5 text-meta">
              <input type="checkbox" name="verified" value="1" defaultChecked={Boolean(f.verified)} className="accent-[var(--primary)]" /> Verified only
            </label>
            <label className="flex items-center gap-1.5 text-meta">
              <input type="checkbox" name="saved" value="1" defaultChecked={Boolean(f.saved)} className="accent-[var(--primary)]" /> Saved only
            </label>
          </div>
        </details>
      </form>

      <p className="text-meta text-muted-foreground tabular-nums">{total} {total === 1 ? "job" : "jobs"}</p>

      {rows.length === 0 ? (
        <EmptyState icon={<Briefcase />} title={f.saved ? "You haven't saved any jobs yet." : "We're gathering jobs for you. New ones show up here all day."} />
      ) : (
        <ul className="flex flex-col gap-2">
          {rows.map((r) => (
            <JobCard key={r.job.id} job={r.job} score={r.score} state={r.state} isNew={isNew(r.job.first_seen_at)} />
          ))}
        </ul>
      )}
      {hasMore ? (
        <Link href={keep({ page: String((f.page ?? 1) + 1) })} className={buttonVariants({ variant: "secondary", className: "self-center" })} scroll={false}>
          Show more
        </Link>
      ) : null}
    </div>
  );
}
