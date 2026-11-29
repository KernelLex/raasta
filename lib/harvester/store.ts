import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { NormalizedJob } from "@/lib/jobs/types";
import { startOfUtcDay } from "@/lib/quota";
import type { Database, Json } from "@/lib/supabase/database.types";
import type { Verification } from "./scam";
import { contentHash } from "./text";
import type { BoardHint, Candidate, CapturedPost, HarvestSource, SourceStatus } from "./types";

type Admin = SupabaseClient<Database>;

/** A raw post as the pipeline reads it back. */
export type StoredPost = {
  id: string;
  source_id: string | null;
  external_id: string;
  url: string | null;
  posted_at: string | null;
  text: string | null;
  links: string[];
  content_hash: string;
  stage: string;
  attempts: number;
};

export type Sighting = { job_id: string; raw_post_id: string; source_id: string | null; place: string };
export type JobVerdict = { verification: Verification; scam_score: number; scam_reasons: string[]; official_url?: string | null; company_id?: string | null };

/**
 * Everything the harvester writes or reads, behind one interface so the pipeline can be unit-tested with an
 * in-memory store. The real one runs with the secret key (Inngest only, CLAUDE.md rules).
 */
export type HarvestStore = {
  insertPosts(source: HarvestSource, posts: CapturedPost[]): Promise<number>;
  /** ids and whether each row was created by this call, aligned with the input. */
  ingestJobs(jobs: NormalizedJob[]): Promise<{ id: string | null; created: boolean }[]>;
  recordSightings(rows: Sighting[]): Promise<void>;
  /**
   * A post's verdict. On a job the post created it's written as is; on a job that already existed (merged) it can
   * only upgrade to verified_official, so a scam post copying a real job never hides the real one.
   */
  setVerdict(jobId: string, verdict: JobVerdict, created: boolean): Promise<void>;
  findOfficial(company: string, title: string, city: string | null): Promise<{ id: string; apply_url: string | null; score: number } | null>;
  upsertCompany(name: string, domain?: string | null, ats?: BoardHint | null): Promise<string | null>;
  addBoards(boards: BoardHint[], discoveredFrom: string): Promise<void>;
  addCandidates(candidates: Candidate[]): Promise<number>;
  postsInStage(stage: string, limit: number): Promise<StoredPost[]>;
  /** An earlier post with the same content hash (any source), and the jobs it produced. */
  earlierWithHash(hash: string, beforeId: string): Promise<{ id: string; stage: string; jobIds: string[] } | null>;
  /** Later copies of a post (same hash) waiting as duplicates, so they can get sightings once it's read. */
  duplicatesOf(hash: string): Promise<{ id: string; source_id: string | null }[]>;
  setStage(postId: string, stage: string, patch?: { extraction?: Record<string, unknown>; error?: string | null; attempts?: number }): Promise<void>;
  source(id: string): Promise<HarvestSource | null>;
};

export function dbStore(admin: Admin): HarvestStore {
  return {
    async insertPosts(source, posts) {
      if (!posts.length) return 0;
      const rows = posts.map((p) => ({
        source_id: source.id,
        external_id: p.externalId,
        url: p.url,
        posted_at: p.postedAt,
        text: p.text,
        image_urls: p.imageUrls,
        links: p.links,
        content_hash: contentHash(p.text, p.links),
        stage: "captured",
      }));
      const { data, error } = await admin.from("raw_posts").upsert(rows, { onConflict: "source_id,external_id", ignoreDuplicates: true }).select("id");
      if (error) throw new Error(`insert raw_posts: ${error.message}`);
      return data?.length ?? 0;
    },

    async ingestJobs(jobs) {
      const out: { id: string | null; created: boolean }[] = [];
      for (let i = 0; i < jobs.length; i += 200) {
        const { data, error } = await admin.rpc("ingest_jobs", { p: jobs.slice(i, i + 200) as unknown as Json });
        if (error) throw new Error(`ingest_jobs: ${error.message}`);
        const r = data as { ids?: (string | null)[]; created?: boolean[] };
        (r.ids ?? []).forEach((id, k) => out.push({ id, created: Boolean(r.created?.[k]) }));
      }
      return out;
    },

    async recordSightings(rows) {
      if (!rows.length) return;
      const { error } = await admin.rpc("record_sightings", { p: rows as unknown as Json });
      if (error) throw new Error(`record_sightings: ${error.message}`);
    },

    async setVerdict(jobId, v, created) {
      const extra = { ...(v.official_url ? { official_url: v.official_url } : {}), ...(v.company_id ? { company_id: v.company_id } : {}) };
      if (!created && v.verification !== "verified_official") {
        if (v.company_id) await admin.from("jobs").update({ company_id: v.company_id }).eq("id", jobId).is("company_id", null);
        return;
      }
      const patch = created
        ? { verification: v.verification, scam_score: v.scam_score, scam_reasons: v.scam_reasons as unknown as Json, ...extra }
        : { verification: v.verification, ...extra };
      // The employer's own listing gets its standing from its board, never from a post.
      let q = admin.from("jobs").update(patch).eq("id", jobId).lt("apply_priority", 3);
      // A merged job already labelled a scam isn't cleared by a post either (only by the employer's board).
      if (!created) q = q.neq("verification", "likely_scam");
      const { error } = await q;
      if (error) throw new Error(`set verdict: ${error.message}`);
    },

    async findOfficial(company, title, city) {
      const { data, error } = await admin.rpc("find_official_job", { p_company: company, p_title: title, p_city: city });
      if (error) throw new Error(`find_official_job: ${error.message}`);
      const best = data?.[0];
      return best ? { id: best.id, apply_url: best.apply_url, score: Number(best.score) } : null;
    },

    async upsertCompany(name, domain, ats) {
      const { data, error } = await admin.rpc("upsert_company", { p_name: name, p_domain: domain ?? null, p_ats_type: ats?.ats ?? null, p_ats_token: ats?.token ?? null });
      if (error) throw new Error(`upsert_company: ${error.message}`);
      return data ?? null;
    },

    async addBoards(boards, discoveredFrom) {
      if (!boards.length) return;
      await admin
        .from("ats_boards")
        .upsert(boards.map((b) => ({ ats_type: b.ats, token: b.token, company: b.company ?? null, discovered_from: discoveredFrom, country_hint: "IN" })), { onConflict: "ats_type,token", ignoreDuplicates: true });
    },

    async addCandidates(candidates) {
      if (!candidates.length) return 0;
      const { data } = await admin
        .from("sources")
        .upsert(
          candidates.map((c) => ({ kind: c.kind, handle: c.handle, status: "candidate", tier: "C", poll_interval_min: 1_440, discovered_from: c.discoveredFrom, country_hint: "IN", quality: { candidate_since: new Date().toISOString() } })),
          { onConflict: "kind,handle", ignoreDuplicates: true },
        )
        .select("id");
      return data?.length ?? 0;
    },

    async postsInStage(stage, limit) {
      const { data, error } = await admin
        .from("raw_posts")
        .select("id, source_id, external_id, url, posted_at, text, links, content_hash, stage, attempts")
        .eq("stage", stage)
        .order("posted_at", { ascending: false, nullsFirst: false })
        .limit(limit);
      if (error) throw new Error(`raw_posts: ${error.message}`);
      return (data ?? []).map((r) => ({ ...r, links: r.links ?? [] }));
    },

    async earlierWithHash(hash, beforeId) {
      const { data } = await admin.from("raw_posts").select("id, stage").eq("content_hash", hash).neq("id", beforeId).not("stage", "in", "(captured,failed,stale)").order("fetched_at").limit(1).maybeSingle();
      if (!data) return null;
      const { data: s } = await admin.from("job_sightings").select("job_id").eq("raw_post_id", data.id);
      return { id: data.id, stage: data.stage, jobIds: [...new Set((s ?? []).map((x) => x.job_id).filter((x): x is string => Boolean(x)))] };
    },

    async duplicatesOf(hash) {
      const { data } = await admin.from("raw_posts").select("id, source_id").eq("content_hash", hash).eq("stage", "duplicate");
      return data ?? [];
    },

    async setStage(postId, stage, patch = {}) {
      await admin
        .from("raw_posts")
        .update({ stage, processed_at: new Date().toISOString(), ...(patch.extraction ? { extraction: patch.extraction as unknown as Json } : {}), ...(patch.error !== undefined ? { error: patch.error } : {}), ...(patch.attempts !== undefined ? { attempts: patch.attempts } : {}) })
        .eq("id", postId);
    },

    async source(id) {
      const { data } = await admin.from("sources").select("*").eq("id", id).maybeSingle();
      return (data as unknown as HarvestSource) ?? null;
    },
  };
}

/** Groq tokens the harvester used today (UTC), from ai_usage: our own daily budget under the free plan. */
export async function groqTokensToday(admin: Admin, now = new Date()): Promise<number> {
  const { data } = await admin.from("ai_usage").select("input_tokens, output_tokens").eq("provider", "groq").gte("created_at", startOfUtcDay(now).toISOString()).limit(5_000);
  return (data ?? []).reduce((s, r) => s + Number(r.input_tokens ?? 0) + Number(r.output_tokens ?? 0), 0);
}

/** Source bookkeeping after a poll. */
export async function saveSourcePoll(
  admin: Admin,
  source: HarvestSource,
  patch: { status?: SourceStatus; cursor?: Record<string, unknown>; interval: number; nextPollAt: Date; ok: boolean; error?: string | null; failures: number; quality: Record<string, unknown> },
) {
  await admin
    .from("sources")
    .update({
      ...(patch.status ? { status: patch.status } : {}),
      ...(patch.cursor ? { cursor: patch.cursor as unknown as Json } : {}),
      poll_interval_min: patch.interval,
      next_poll_at: patch.nextPollAt.toISOString(),
      consecutive_failures: patch.failures,
      last_error: patch.error ?? null,
      quality: patch.quality as unknown as Json,
      ...(patch.ok ? { last_success_at: new Date().toISOString() } : {}),
    })
    .eq("id", source.id);
}
