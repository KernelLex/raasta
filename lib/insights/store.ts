import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canonicalSkill } from "@/lib/skills/canonical";
import type { Database } from "@/lib/supabase/database.types";
import type { VaultDraft } from "@/lib/vault/draft";
import type { MatchedJob } from "./fit";
import { computeSkillDemand, DEMAND, familyForTitle, type DemandJob } from "./skill-demand";

type Db = SupabaseClient<Database>;

/** Reads the last 60 days of crawled jobs, computes skill demand and replaces `skill_demand` (secret key). */
export async function refreshSkillDemand(admin: Db, now = Date.now()): Promise<{ jobs: number; rows: number }> {
  const since = new Date(now - 2 * DEMAND.windowDays * 86_400_000).toISOString();
  const jobs: DemandJob[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("jobs")
      .select("title, skills, country, city, posted_at, first_seen_at")
      .is("added_by", null)
      .neq("verification", "likely_scam")
      .or(`posted_at.gte.${since},and(posted_at.is.null,first_seen_at.gte.${since})`)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(`skill demand: ${error.message}`);
    for (const j of data ?? []) jobs.push({ title: j.title, skills: j.skills, country: j.country, city: j.city, at: j.posted_at ?? j.first_seen_at ?? "" });
    if (!data || data.length < 1000) break;
  }

  const rows = computeSkillDemand(jobs, now);
  const computed_at = new Date(now).toISOString();
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin.from("skill_demand").upsert(rows.slice(i, i + 500).map((r) => ({ ...r, computed_at })));
    if (error) throw new Error(`skill demand upsert: ${error.message}`);
  }
  await admin.from("skill_demand").delete().lt("computed_at", computed_at);
  return { jobs: jobs.length, rows: rows.length };
}

export type DemandView = {
  family: string;
  country: string;
  city: string;
  total: number;
  computedAt: string | null;
  skills: { skill: string; share: number; trend: number | null; count: number; have: boolean }[];
};

/** Your vault skills in canonical form (to say "you have it" / "a gap"). */
export function vaultSkillSet(vault: VaultDraft): Set<string> {
  const names = [...vault.skills.map((s) => s.name), ...vault.projects.flatMap((p) => p.tech)];
  return new Set(names.map((n) => (canonicalSkill(n) ?? n).toLowerCase()));
}

/**
 * Demand for the user's target roles: one view per distinct family (max 2), in their first city when there's
 * enough data there, else the whole country.
 */
export async function loadDemand(supabase: Db, input: { titles: string[]; country: string; city?: string; vault: VaultDraft }, limit = 12): Promise<DemandView[]> {
  const families = [...new Set(input.titles.map(familyForTitle))].slice(0, 2);
  if (!families.length) families.push("all");
  const have = vaultSkillSet(input.vault);
  const views: DemandView[] = [];
  for (const family of families) {
    let city = input.city ?? "";
    let { data } = await supabase.from("skill_demand").select("skill, share, trend, job_count, total, computed_at").eq("family", family).eq("country", input.country).eq("city", city).eq("window_days", DEMAND.windowDays).order("share", { ascending: false }).limit(limit);
    if (!data?.length && city) {
      city = "";
      ({ data } = await supabase.from("skill_demand").select("skill, share, trend, job_count, total, computed_at").eq("family", family).eq("country", input.country).eq("city", "").eq("window_days", DEMAND.windowDays).order("share", { ascending: false }).limit(limit));
    }
    if (!data?.length) continue;
    views.push({
      family,
      country: input.country,
      city,
      total: data[0].total,
      computedAt: data[0].computed_at,
      skills: data.map((r) => ({ skill: r.skill, share: Number(r.share), trend: r.trend === null ? null : Number(r.trend), count: r.job_count ?? 0, have: have.has(r.skill.toLowerCase()) })),
    });
  }
  return views;
}

/** The user's job matches with what Career Fit needs (not hidden), best first. */
export async function loadMatchedJobs(db: Db, userId: string): Promise<MatchedJob[]> {
  const { data } = await db
    .from("job_matches")
    .select("score, state, jobs(id, title, company, salary_min, salary_max, salary_currency, salary_period)")
    .eq("user_id", userId)
    .neq("state", "hidden")
    .order("score", { ascending: false })
    .limit(500);
  return (data ?? []).flatMap((m) => {
    const j = m.jobs as { id: string; title: string; company: string; salary_min: number | null; salary_max: number | null; salary_currency: string | null; salary_period: string | null } | null;
    return j ? [{ ...j, score: Number(m.score), salary_min: j.salary_min === null ? null : Number(j.salary_min), salary_max: j.salary_max === null ? null : Number(j.salary_max) }] : [];
  });
}
