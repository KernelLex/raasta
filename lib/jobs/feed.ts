import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/supabase/database.types";
import type { MatchBreakdown } from "./match";

type Client = SupabaseClient<Database>;

/** Feed filters (BUILD.md §9.5), read from the URL so the page works without JavaScript. */
export const feedFiltersSchema = z.object({
  q: z.string().trim().max(80).optional().catch(undefined),
  setup: z.enum(["remote", "onsite", "hybrid"]).optional().catch(undefined),
  city: z.string().trim().max(60).optional().catch(undefined),
  min: z.coerce.number().int().min(0).max(100).optional().catch(undefined),
  days: z.coerce.number().int().min(1).max(60).optional().catch(undefined),
  pay: z.literal("1").optional().catch(undefined),
  verified: z.literal("1").optional().catch(undefined),
  type: z.enum(["full_time", "intern", "contract", "part_time"]).optional().catch(undefined),
  ats: z.enum(["greenhouse", "lever", "ashby"]).optional().catch(undefined),
  sort: z.enum(["match", "recent", "hot"]).optional().catch(undefined),
  saved: z.literal("1").optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(50).optional().catch(undefined),
});
export type FeedFilters = z.infer<typeof feedFiltersSchema>;

export const PAGE_SIZE = 30;

const JOB_FIELDS =
  "id, title, company, company_logo, city, country, remote, employment_type, seniority, salary_min, salary_max, salary_currency, salary_period, posted_at, first_seen_at, seen_count, deadline, verification, apply_priority, ats_type, apply_url";

export type FeedJob = {
  id: string;
  title: string;
  company: string;
  company_logo: string | null;
  city: string | null;
  country: string | null;
  remote: "onsite" | "hybrid" | "remote" | "unknown" | null;
  employment_type: string | null;
  seniority: string | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null;
  salary_period: string | null;
  posted_at: string | null;
  first_seen_at: string | null;
  seen_count: number;
  deadline: string | null;
  verification: string;
  apply_priority: number;
  ats_type: string | null;
  apply_url: string | null;
};
export type FeedRow = { score: number; state: string; breakdown: MatchBreakdown; job: FeedJob };

export async function loadFeed(supabase: Client, userId: string, f: FeedFilters, limit = PAGE_SIZE) {
  const page = f.page ?? 1;
  let q = supabase
    .from("job_matches")
    .select(`score, state, breakdown, jobs!inner(${JOB_FIELDS})`, { count: "exact" })
    .eq("user_id", userId)
    .eq("jobs.is_active", true);

  q = f.saved ? q.eq("state", "saved") : q.neq("state", "hidden");
  if (f.min) q = q.gte("score", f.min);
  if (f.setup) q = q.eq("jobs.remote", f.setup);
  if (f.city) q = q.ilike("jobs.city", f.city);
  if (f.type) q = q.eq("jobs.employment_type", f.type);
  if (f.ats) q = q.eq("jobs.ats_type", f.ats);
  if (f.pay) q = q.not("jobs.salary_max", "is", null);
  if (f.verified) q = q.or("apply_priority.eq.3,verification.eq.verified_official", { referencedTable: "jobs" });
  if (f.days) q = q.gte("jobs.first_seen_at", new Date(Date.now() - f.days * 86_400_000).toISOString());
  if (f.q) {
    const term = f.q.replace(/[%,()]/g, " ");
    q = q.or(`title.ilike.%${term}%,company.ilike.%${term}%`, { referencedTable: "jobs" });
  }

  if (f.sort === "recent") q = q.order("first_seen_at", { ascending: false, referencedTable: "jobs" }).order("score", { ascending: false });
  else if (f.sort === "hot") q = q.order("seen_count", { ascending: false, referencedTable: "jobs" }).order("score", { ascending: false });
  else q = q.order("score", { ascending: false });

  const { data, count, error } = await q.range(0, page * limit - 1);
  if (error) throw new Error(`loadFeed: ${error.message}`);
  const rows: FeedRow[] = (data ?? []).map((r) => ({
    score: Number(r.score),
    state: r.state,
    breakdown: r.breakdown as unknown as MatchBreakdown,
    job: r.jobs as unknown as FeedJob,
  }));
  // PostgREST orders embedded-table sorts only within the parent; sort again for recent/hot.
  if (f.sort === "recent") rows.sort((a, b) => (b.job.first_seen_at ?? "").localeCompare(a.job.first_seen_at ?? "") || b.score - a.score);
  if (f.sort === "hot") rows.sort((a, b) => b.job.seen_count - a.job.seen_count || b.score - a.score);
  return { rows, total: count ?? rows.length, hasMore: (count ?? 0) > page * limit };
}

export const isVerified = (j: Pick<FeedJob, "verification" | "apply_priority">) => j.verification === "verified_official" || j.apply_priority === 3;
