import { Compass, GraduationCap, Lightbulb } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { CareerFitView, type FitDocV1, type FitDocV2 } from "@/components/insights/career-fit";
import { DemandList, regionName } from "@/components/insights/demand";
import { RoadmapList, type RoadmapDoc } from "@/components/insights/roadmap";
import { SalaryCheck, type SalaryDoc } from "@/components/insights/salary-check";
import { TaskRunner } from "@/components/insights/task-runner";
import { requireUser } from "@/lib/auth/roles";
import { loadDemand } from "@/lib/insights/store";
import { loadPreferences } from "@/lib/preferences/store";
import { currencyFor } from "@/lib/salary/core";
import { createClient } from "@/lib/supabase/server";
import { loadConfirmedVault } from "@/lib/vault/store";
import { startCareerFit, startLearningRoadmap } from "./actions";
import { formatDate } from "@/lib/format/date";

export const metadata: Metadata = { title: "Insights" };

const shortDate = (iso: string) => formatDate(iso);

export default async function InsightsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const latest = (type: string) => supabase.from("generated_docs").select("content, created_at").eq("user_id", user.id).eq("type", type).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const [{ prefs, saved }, vault, { data: fitRow }, { data: roadmapRow }, { data: salaryRow }] = await Promise.all([loadPreferences(supabase, user.id), loadConfirmedVault(supabase, user.id), latest("career_fit"), latest("learning_roadmap"), latest("salary_check")]);

  if (!saved || prefs.target_titles.length === 0) {
    return (
      <div className="flex flex-col gap-10">
        <PageHeader title="Insights" description="What employers ask for, what to learn next, and the roles that fit you now." />
        <EmptyState icon={<Lightbulb />} title="Tell us which roles you want, and we'll show where you stand." action={<Link href="/settings#preferences" className="text-body text-primary hover:underline">Set your preferences</Link>} />
      </div>
    );
  }

  const country = prefs.countries[0];
  const views = await loadDemand(supabase, { titles: prefs.target_titles, country, city: prefs.cities[0], vault });
  const fit = (fitRow?.content as FitDocV1 | FitDocV2 | null) ?? null;
  const roadmap = (roadmapRow?.content as RoadmapDoc | null) ?? null;
  const gaps = views[0]?.skills.filter((s) => !s.have).length ?? 0;

  return (
    <div className="flex flex-col gap-12">
      <PageHeader title="Insights" description="What employers ask for, what to learn next, and the roles that fit you now." />

      <div className="grid grid-cols-1 gap-12 xl:grid-cols-2 xl:items-start">
      <section className="flex min-w-0 flex-col gap-5" aria-labelledby="demand-h">
        <h2 id="demand-h" className="text-section font-medium">What employers ask for</h2>
        {views.length ? (
          views.map((v) => <DemandList key={v.family} view={v} />)
        ) : (
          <p className="text-body text-muted-foreground">Not enough recent jobs for {prefs.target_titles[0]} in {regionName(country)} yet. We update this every night.</p>
        )}
      </section>

      <section className="flex flex-col gap-5" aria-labelledby="plan-h">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="plan-h" className="text-section font-medium">Your learning plan</h2>
          {roadmapRow?.created_at ? <p className="text-meta text-muted-foreground">Updated {shortDate(roadmapRow.created_at)}</p> : null}
        </div>
        {views.length && gaps ? (
          <>
            <p className="text-body text-muted-foreground">The most asked-for skills you don&apos;t have yet, with free ways to learn each one.</p>
            <TaskRunner action={startLearningRoadmap} label={roadmap ? "Refresh my plan" : "Make my learning plan"} icon={<GraduationCap />} />
            {roadmap ? <RoadmapList doc={roadmap} /> : null}
          </>
        ) : views.length ? (
          <p className="text-body text-muted-foreground">You already have the skills these jobs ask for most.</p>
        ) : (
          <p className="text-body text-muted-foreground">Your plan appears once we have enough recent jobs for your role.</p>
        )}
      </section>

      <section className="flex flex-col gap-5" aria-labelledby="fit-h">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="fit-h" className="text-section font-medium">Roles that fit you</h2>
          {fitRow?.created_at ? <p className="text-meta text-muted-foreground">Updated {shortDate(fitRow.created_at)}</p> : null}
        </div>
        <TaskRunner action={startCareerFit} label={fit ? "Refresh" : "Find roles that fit me"} icon={<Compass />} primary={!fit} />
        {fit ? <CareerFitView doc={fit} /> : null}
      </section>

      <section className="flex flex-col gap-5" aria-labelledby="pay-h">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 id="pay-h" className="text-section font-medium">Salary check</h2>
          {salaryRow?.created_at ? <p className="text-meta text-muted-foreground">Checked {shortDate(salaryRow.created_at)}</p> : null}
        </div>
        <p className="text-body text-muted-foreground">What this role really pays, from salaries posted on real jobs first. Every number has a source.</p>
        <SalaryCheck
          latest={(salaryRow?.content as SalaryDoc | null) ?? null}
          defaults={{ roles: prefs.target_titles, cities: prefs.cities, country, countryName: regionName(country), currency: currencyFor(country), seniority: prefs.seniority ?? "" }}
        />
      </section>
      </div>
    </div>
  );
}
