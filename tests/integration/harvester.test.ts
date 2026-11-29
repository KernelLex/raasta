import { randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import type { RunDeps } from "@/lib/ai/run";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import type { HttpGet } from "@/lib/harvester/http";
import { describeSource, readPost, triagePost, type PipelineDeps } from "@/lib/harvester/pipeline";
import { dbStore } from "@/lib/harvester/store";
import { contentHash } from "@/lib/harvester/text";
import type { HarvestSource } from "@/lib/harvester/types";
import { normalizePosting, type NormalizedJob } from "@/lib/jobs/types";
import type { Json } from "@/lib/supabase/database.types";
import { admin } from "./helpers";

/** Phase 3b acceptance against the real database (migration ...0020). Synthetic companies and channels only. */
const tag = randomBytes(3).toString("hex");
const CO = (s: string) => `Synthetic ${s} ${tag}`;

afterAll(async () => {
  const { data: srcs } = await admin.from("sources").select("id").like("handle", `synthetic_${tag}%`);
  const ids = (srcs ?? []).map((s) => s.id);
  if (ids.length) await admin.from("raw_posts").delete().in("source_id", ids);
  await admin.from("sources").delete().like("handle", `synthetic_${tag}%`);
  await admin.from("jobs").delete().ilike("company", `Synthetic%${tag}%`);
  await admin.from("companies").delete().ilike("name", `Synthetic%${tag}%`);
});

const ingest = async (items: NormalizedJob[]) => {
  const { data, error } = await admin.rpc("ingest_jobs", { p: items as unknown as Json });
  if (error) throw new Error(error.message);
  return data as { ids: string[]; created: boolean[] };
};
const job = (company: string, title: string, city: string, over: Partial<NormalizedJob> = {}) =>
  ({ ...normalizePosting({ source: "telegram", sourceJobId: randomBytes(4).toString("hex"), title, company, locations: [`${city}, India`], description: "Synthetic.", applyUrl: "https://synthetic.example/apply", applyPriority: 1, raw: {} }, ["IN"])!, ...over });

describe("ingest_jobs, Phase 3b", () => {
  it("counts places, not adapters, and returns ids and created flags", async () => {
    const a = job(CO("Places"), "Data Analyst", "Pune", { place: `telegram:synthetic_${tag}_a` });
    const r1 = await ingest([a]);
    const r2 = await ingest([{ ...a, place: `telegram:synthetic_${tag}_b` }]);
    expect(r1.created).toEqual([true]);
    expect(r2).toMatchObject({ ids: r1.ids, created: [false] });
    const { data } = await admin.from("jobs").select("sources, seen_count").eq("id", r1.ids[0]).single();
    expect(data).toMatchObject({ seen_count: 2 });
    expect(data!.sources).toHaveLength(2);
  });

  it("only the employer's board keeps an employer-ATS job alive", async () => {
    const ats = job(CO("Live"), "Backend Engineer", "Bengaluru", { source: "greenhouse", apply_priority: 3, ats_type: "greenhouse", ats_board_token: `synthetic-${tag}` });
    const { ids } = await ingest([ats]);
    const old = new Date(Date.now() - 10 * 86_400_000).toISOString();
    await admin.from("jobs").update({ last_seen_at: old, is_active: false }).eq("id", ids[0]);
    await ingest([{ ...ats, source: "jsearch", apply_priority: 2, place: "jsearch" }]); // a lower-priority listing of the same job
    const { data } = await admin.from("jobs").select("last_seen_at, is_active, seen_count").eq("id", ids[0]).single();
    expect(data!.is_active).toBe(false); // not reopened
    expect(new Date(data!.last_seen_at!).getTime()).toBeLessThan(Date.now() - 9 * 86_400_000);
    expect(data!.seen_count).toBe(2); // but it does count as another place
  });

  it("a likely scam never merges into a real job; the employer's board clears an earlier scam label", async () => {
    const real = job(CO("Brand"), "Systems Engineer", "Bengaluru", { source: "jsearch", apply_priority: 2, place: "jsearch" });
    const { ids: [realId] } = await ingest([real]);
    const { ids: [scamId], created } = await ingest([{ ...real, source: "telegram", apply_priority: 1, place: `telegram:synthetic_${tag}_s`, verification: "likely_scam", scam_score: 0.95, scam_reasons: ["Asks for a fee or deposit"] }]);
    expect(created).toEqual([true]);
    expect(scamId).not.toBe(realId);
    const { data: rows } = await admin.from("jobs").select("id, verification, seen_count, dedupe_key").in("id", [realId, scamId]);
    const byId = Object.fromEntries((rows ?? []).map((r) => [r.id, r]));
    expect(byId[realId]).toMatchObject({ verification: "unverified", seen_count: 1 });
    expect(byId[scamId]).toMatchObject({ verification: "likely_scam", dedupe_key: `scam:${real.dedupe_key}` });

    // A scam-labelled row that the employer's own board later lists is cleared.
    const other = job(CO("Cleared"), "QA Engineer", "Pune");
    const { ids: [oid] } = await ingest([other]);
    await admin.from("jobs").update({ verification: "suspicious", scam_score: 0.4 }).eq("id", oid);
    await ingest([{ ...other, source: "greenhouse", apply_priority: 3 }]);
    const { data: cleared } = await admin.from("jobs").select("verification, scam_score").eq("id", oid).single();
    expect(cleared).toMatchObject({ verification: "unverified", scam_score: 0 });
  });
});

describe("harvester SQL helpers", () => {
  it("find_official_job finds the employer's listing by company and similar title", async () => {
    const ats = job(CO("Official"), "Frontend Developer", "Chennai", { source: "greenhouse", apply_priority: 3, apply_url: "https://boards.greenhouse.io/synthetic/jobs/1" });
    await ingest([ats]);
    const store = dbStore(admin);
    const hit = await store.findOfficial(`${CO("Official")} Pvt Ltd`, "Frontend Developer (React)", "Chennai");
    expect(hit?.apply_url).toBe("https://boards.greenhouse.io/synthetic/jobs/1");
    expect(await store.findOfficial(CO("Official"), "Chartered Accountant", "Chennai")).toBeNull();
  });

  it("claim_due_sources leases each due source to one tick only", async () => {
    const handle = `synthetic_${tag}_lease`;
    // career_page: a kind with no seeded sources, so leasing here doesn't delay real polls.
    await admin.from("sources").insert({ kind: "career_page", handle, status: "active", tier: "A", next_poll_at: new Date(Date.now() - 60_000).toISOString() });
    const first = await admin.rpc("claim_due_sources", { p_kinds: ["career_page"], p_limit: 500, p_lease_minutes: 20 });
    const second = await admin.rpc("claim_due_sources", { p_kinds: ["career_page"], p_limit: 500, p_lease_minutes: 20 });
    expect((first.data ?? []).some((s) => s.handle === handle)).toBe(true);
    expect((second.data ?? []).some((s) => s.handle === handle)).toBe(false);
  });
});

describe("pipeline on the real database", () => {
  it("the same job posted in 10 channels is 1 job with seen_count 10", async () => {
    const store = dbStore(admin);
    const company = CO("Helio");
    const base = `${company} is hiring Graduate Engineers in Pune. Batch 2026. Apply on the careers page.`;
    const links = ["https://careers.synthetichelio.example/get-2026"];
    const sources: HarvestSource[] = [];
    for (let i = 1; i <= 10; i++) {
      const handle = `synthetic_${tag}_ch${i}`;
      const { data } = await admin.from("sources").insert({ kind: "telegram_public", handle, status: "active", tier: "B", country_hint: "IN" }).select("*").single();
      sources.push(data as unknown as HarvestSource);
      await store.insertPosts(data as unknown as HarvestSource, [{ externalId: "1", url: `https://t.me/${handle}/1`, postedAt: new Date().toISOString(), text: `${base}\nJoin @${handle} for daily jobs`, imageUrls: [], links: [...links, `https://t.me/${handle}`] }]);
    }
    const { data: posts } = await admin.from("raw_posts").select("id, content_hash").in("source_id", sources.map((s) => s.id));
    expect(new Set((posts ?? []).map((p) => p.content_hash)).size).toBe(1);
    expect(posts![0].content_hash).toBe(contentHash(`${base}\nJoin @another_channel for daily jobs`, links));

    let calls = 0;
    const groq: ProviderCall = async (route, request) => {
      calls++;
      const out = request.system.startsWith("You judge")
        ? { label: "legit", reasons: [] }
        : { is_job_post: true, link_hidden: false, jobs: [{ company, role: "Graduate Engineer", locations: ["Pune"], work_mode: "onsite", employment_type: "full_time", batches: [2026], degrees: [], branches: [], min_cgpa: null, experience_min_years: 0, experience_max_years: 0, pay_text: "", pay_min: null, pay_max: null, pay_currency: null, pay_period: "unknown", deadline: null, skills: [], link_refs: [1], summary: "Graduate engineer role." }] };
      return { text: JSON.stringify(out), model: route.model, usage: { ...emptyUsage(), inputTokens: 900, outputTokens: 200 }, stopReason: "stop" };
    };
    const run: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: groq, xai: groq, groq }, xaiEnabled: false, now: () => 0 };
    const byId = new Map(sources.map((s) => [s.id, describeSource("telegram_public", s.handle, "IN")]));
    const http: HttpGet = async (url) => ({ status: 404, url, headers: new Headers(), text: "", redirects: [] });
    const deps: PipelineDeps = { store, http, robots: async () => true, fetchAts: async () => { throw new Error("none"); }, run, countries: ["IN"], aggregatorHosts: new Set(), sourceInfo: async (id) => byId.get(id ?? "")! };

    // Only this test's posts (the database may hold real harvested posts too).
    const ours = async (stage: string) => {
      const { data } = await admin.from("raw_posts").select("id, source_id, external_id, url, posted_at, text, links, content_hash, stage, attempts").in("source_id", sources.map((s) => s.id)).eq("stage", stage).order("fetched_at");
      return (data ?? []).map((r) => ({ ...r, links: r.links ?? [] }));
    };
    for (const p of await ours("captured")) await triagePost(deps, p);
    const [queued] = await ours("queued_ai");
    expect(await readPost(deps, queued)).toMatchObject({ status: "done", jobs: 1 });

    const { data: jobs } = await admin.from("jobs").select("id, seen_count, verification, apply_priority").eq("company", company);
    expect(jobs).toHaveLength(1);
    expect(jobs![0]).toMatchObject({ seen_count: 10, verification: "verified_official", apply_priority: 2 });
    const { count } = await admin.from("job_sightings").select("job_id", { count: "exact", head: true }).eq("job_id", jobs![0].id);
    expect(count).toBe(10);
    expect(calls).toBe(1);

    // Sightings are idempotent: recording the same ones again changes nothing.
    await store.recordSightings([{ job_id: jobs![0].id, raw_post_id: queued.id, source_id: queued.source_id, place: byId.get(queued.source_id!)!.place }]);
    const { data: again } = await admin.from("jobs").select("seen_count").eq("id", jobs![0].id).single();
    expect(again!.seen_count).toBe(10);
  });
});
