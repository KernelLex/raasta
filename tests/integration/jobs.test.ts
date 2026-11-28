import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { companyKey } from "@/lib/jobs/text";
import { crawlBoard, recomputeMatches, requestsToday, runAggregators } from "@/lib/jobs/pipeline";
import { parseGreenhouse } from "@/lib/jobs/sources/ats";
import { parseJSearch } from "@/lib/jobs/sources/aggregators";
import { normalizePosting } from "@/lib/jobs/types";
import type { Json } from "@/lib/supabase/database.types";
import { admin, createTestUser, deleteTestUsers } from "./helpers";

/** Phase 3 acceptance criteria against the real database (synthetic companies only). */
const fx = (f: string) => JSON.parse(readFileSync(path.resolve(__dirname, "../fixtures/jobs", f), "utf8"));
const tag = randomBytes(3).toString("hex");
const SYNTH = `Synthetic Dedupe ${tag}`;
const BOARD = `synthetic-board-${tag}`;
const DEDUPE_BOARD = `synthetic-dedupe-${tag}`;

afterAll(async () => {
  await admin.from("jobs").delete().ilike("company", `Synthetic%${tag}%`);
  await admin.from("jobs").delete().in("ats_board_token", [BOARD, DEDUPE_BOARD]);
  await admin.from("jobs").delete().in("company", ["Synthetic Retail Ltd", "Synthetic QA Labs", "Synthetic Retail", "Synthetic QA Labs"]);
  await deleteTestUsers();
});

describe("de-duplication across sources", () => {
  it("the same job from Greenhouse and JSearch is stored once, with the employer link and both sources", async () => {
    const ghRaw = { ...parseGreenhouse(fx("greenhouse.json"), DEDUPE_BOARD, `${SYNTH} Private Limited`)[0] };
    const jsRaw = { ...parseJSearch(fx("jsearch.json"))[0], company: SYNTH };
    const js = normalizePosting(jsRaw, ["IN"])!;
    const gh = normalizePosting(ghRaw, ["IN"])!;

    // JSearch first (no employer link yet), then the board.
    await admin.rpc("ingest_jobs", { p: [{ ...js, apply_priority: 1, apply_url: "https://www.linkedin.com/jobs/view/123", ats_type: null }] as unknown as Json });
    await admin.rpc("ingest_jobs", { p: [gh] as unknown as Json });

    const { data } = await admin.from("jobs").select("id, apply_url, sources, seen_count, ats_type").eq("company_key", companyKey(SYNTH));
    expect(data).toHaveLength(1);
    expect(data![0].ats_type).toBe("greenhouse");
    expect(data![0].apply_url).toContain("greenhouse.io");
    expect([...data![0].sources].sort()).toEqual(["greenhouse", "jsearch"]);
    expect(data![0].seen_count).toBe(2);
  });

  it("a near-identical title at the same company and city also merges (trigram ≥ 0.9)", async () => {
    const base = normalizePosting({ ...parseGreenhouse(fx("greenhouse.json"), DEDUPE_BOARD, `${SYNTH} Two`)[1] }, ["IN"])!;
    await admin.rpc("ingest_jobs", { p: [base] as unknown as Json });
    const variant = { ...base, title: `${base.title}.`, dedupe_key: `${base.dedupe_key}-variant`, source: "adzuna", apply_priority: 1 };
    await admin.rpc("ingest_jobs", { p: [variant] as unknown as Json });
    const { count } = await admin.from("jobs").select("id", { count: "exact", head: true }).eq("company_key", companyKey(`${SYNTH} Two`));
    expect(count).toBe(1);
  });
});

describe("board crawl: runs recorded, closed jobs detected", () => {
  it("records every crawl in ingestion_runs and closes jobs missing for 2 crawls", async () => {
    const board = { id: -1, company: `Synthetic Board ${tag}`, ats_type: "greenhouse", token: BOARD };
    const full = fx("greenhouse.json");
    const r1 = await crawlBoard(admin, board, ["IN"], async () => full);
    expect(r1.fetched).toBe(5);
    expect(r1.relevant).toBeGreaterThanOrEqual(3);

    const runs = await admin.from("ingestion_runs").select("fetched, params").eq("source", "greenhouse").contains("params", { board: BOARD });
    expect(runs.data?.length).toBe(1);
    expect(runs.data?.[0].fetched).toBe(5);

    // The board now lists one job fewer: that job gets a miss, then closes on the second miss.
    const fewer = { jobs: full.jobs.slice(1) };
    const gone = full.jobs[0].title as string;
    await crawlBoard(admin, board, ["IN"], async () => fewer);
    const afterOne = await admin.from("jobs").select("is_active, missed_crawls").eq("ats_board_token", BOARD).eq("title", gone).single();
    expect(afterOne.data).toMatchObject({ is_active: true, missed_crawls: 1 });
    await crawlBoard(admin, board, ["IN"], async () => fewer);
    const afterTwo = await admin.from("jobs").select("is_active, missed_crawls").eq("ats_board_token", BOARD).eq("title", gone).single();
    expect(afterTwo.data).toMatchObject({ is_active: false, missed_crawls: 2 });

    const allRuns = await admin.from("ingestion_runs").select("id").contains("params", { board: BOARD });
    expect(allRuns.data?.length).toBe(3);
  });

  it("a failed fetch is recorded with its error and closes nothing", async () => {
    const board = { id: -1, company: "x", ats_type: "greenhouse", token: BOARD };
    const r = await crawlBoard(admin, board, ["IN"], async () => {
      throw new Error("HTTP 503");
    });
    expect(r).toMatchObject({ fetched: 0, error: "HTTP 503" });
    const { count } = await admin.from("jobs").select("id", { count: "exact", head: true }).eq("ats_board_token", BOARD).eq("is_active", true);
    expect(count).toBeGreaterThan(0);
  });
});

describe("aggregator caps", () => {
  it("stops calling a source at its daily cap, records the skip, and records disabled sources", async () => {
    const u = await createTestUser("planner", { signIn: false });
    await admin.from("preferences").upsert({ user_id: u.id, target_titles: [`Synthetic Role ${tag}`], countries: ["IN"], cities: ["Chennai"], remote_pref: ["onsite"] });

    const calls: string[] = [];
    const usedJ = await requestsToday(admin, "jsearch");
    const usedA = await requestsToday(admin, "adzuna");
    const res = await runAggregators(admin, {
      fetchJson: async (url) => {
        calls.push(url);
        return url.includes("adzuna") ? fx("adzuna.json") : fx("jsearch.json");
      },
      keys: { jsearch: "test-key", jsearchProvider: "openwebninja", adzunaId: "id", adzunaKey: "key" },
      caps: { jsearch: usedJ, adzuna: usedA + 1 }, // jsearch: none left; adzuna: exactly one call
    });
    expect(calls.filter((c) => c.includes("jsearch")).length).toBe(0);
    expect(calls.filter((c) => c.includes("adzuna")).length).toBe(1);
    expect(res.summary.jsearch.skipped).toBe("daily_cap");
    expect(res.summary.adzuna.calls).toBe(1);

    const capRun = await admin.from("ingestion_runs").select("params, errors").eq("source", "jsearch").order("started_at", { ascending: false }).limit(1).single();
    expect((capRun.data?.params as { skipped?: string }).skipped).toBe("daily_cap");

    const off = await runAggregators(admin, { fetchJson: async () => ({}), keys: { jsearchProvider: "openwebninja" }, caps: { jsearch: 999, adzuna: 999 } });
    expect(off.summary.jsearch.skipped).toBe("no_api_key");
    expect(off.summary.adzuna.skipped).toBe("no_api_key");
  });
});

describe("feed acceptance (BUILD.md §17 Phase 3)", () => {
  it("Software Engineer, Bengaluru + Full Stack Developer, Remote → at least 100 active, de-duplicated matches", async () => {
    const u = await createTestUser("feed", { signIn: false });
    await admin.from("preferences").upsert({
      user_id: u.id,
      target_titles: ["Software Engineer", "Full Stack Developer"],
      countries: ["IN"],
      cities: ["Bengaluru"],
      remote_pref: ["onsite", "hybrid", "remote"],
      seniority: "mid",
      years_experience: 3,
      employment_types: ["full_time"],
    });
    const r = await recomputeMatches(admin, u.id);
    expect("kept" in r && r.kept).toBeGreaterThanOrEqual(100);

    const { data } = await admin.from("job_matches").select("score, breakdown, jobs!inner(id, company_key, title, city, country, remote, is_active)").eq("user_id", u.id);
    const rows = data ?? [];
    expect(rows.length).toBeGreaterThanOrEqual(100);
    const jobs = rows.map((x) => x.jobs as unknown as { id: string; company_key: string; title: string; city: string | null; country: string | null; remote: string; is_active: boolean });
    expect(jobs.every((j) => j.is_active)).toBe(true);
    expect(jobs.every((j) => j.country === "IN" || j.remote === "remote")).toBe(true);
    // De-duplicated: no two matches are the same company + title + place.
    const keys = jobs.map((j) => `${j.company_key}|${j.title.toLowerCase()}|${j.city ?? j.remote}`);
    expect(new Set(keys).size).toBe(keys.length);
    // Every breakdown adds up to its score.
    for (const row of rows) {
      const b = row.breakdown as { components: { points: number }[] };
      expect(b.components.reduce((s, c) => s + c.points, 0)).toBe(Number(row.score));
    }
    const bengaluru = jobs.filter((j) => j.city === "Bengaluru").length;
    const remote = jobs.filter((j) => j.remote === "remote").length;
    console.info(`feed: ${rows.length} matches (${bengaluru} Bengaluru, ${remote} remote); excluded: ${JSON.stringify("excluded" in r ? r.excluded : {})}`);
  });
});
