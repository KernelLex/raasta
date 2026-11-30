import "server-only";
import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";
import { loadPreferences } from "@/lib/preferences/store";
import type { Database, Json } from "@/lib/supabase/database.types";
import { loadConfirmedVault } from "@/lib/vault/store";
import { boardFromUrl } from "./discover-boards";
import { embedTexts, toVector } from "./embed";
import { scoreMatch, type MatchJob, type MatchProfile } from "./match";
import { planQueries, remainingCalls, type PlannerPrefs, type Query } from "./query-planner";
import { ATS_TYPES, fetchBoard, type AtsType } from "./sources/ats";
import { ADZUNA_COUNTRIES, JSEARCH_ENDPOINT, parseAdzuna, parseJSearch } from "./sources/aggregators";
import { normalizePosting, type NormalizedJob, type RawPosting } from "./types";
import type { Seniority } from "./text";
import { fetchAll } from "@/lib/supabase/paging";
import { vaultSkills } from "@/lib/vault/skills";

type Admin = SupabaseClient<Database>;
export type FetchJson = (url: string, headers?: Record<string, string>) => Promise<unknown>;

/** Polite fetch for public job APIs: identifies itself, times out, never retries in a tight loop. */
export const politeFetchJson: FetchJson = async (url, headers = {}) => {
  const res = await fetch(url, { headers: { "user-agent": env().HARVESTER_USER_AGENT, accept: "application/json", ...headers }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
};

/** Countries any user cares about (default India), used to keep only relevant jobs. */
export async function activeCountries(admin: Admin): Promise<string[]> {
  const data = await fetchAll("preferences", (from, to) => admin.from("preferences").select("countries").order("user_id").range(from, to));
  const set = new Set<string>(["IN"]);
  for (const r of data) for (const c of r.countries ?? []) set.add(c);
  return [...set];
}

async function ingest(admin: Admin, jobs: NormalizedJob[]) {
  let inserted = 0;
  let updated = 0;
  for (let i = 0; i < jobs.length; i += 200) {
    const { data, error } = await admin.rpc("ingest_jobs", { p: jobs.slice(i, i + 200) as unknown as Json });
    if (error) throw new Error(`ingest_jobs: ${error.message}`);
    const r = data as { inserted: number; updated: number };
    inserted += r.inserted;
    updated += r.updated;
  }
  return { inserted, updated };
}

function normalizeAll(postings: RawPosting[], countries: string[]) {
  const seen = new Set<string>();
  return postings.flatMap((p) => {
    const n = normalizePosting(p, countries);
    if (!n || seen.has(n.dedupe_key)) return [];
    seen.add(n.dedupe_key);
    return [n];
  });
}

// ── Board crawl (BUILD.md §9.3 step 2) ──────────────────
export type Board = { id: number; company: string | null; ats_type: string; token: string };

export async function crawlBoard(admin: Admin, board: Board, countries: string[], fetchJson: FetchJson = politeFetchJson) {
  // started_at comes from the database clock, the same clock that sets jobs.last_seen_at.
  // A local clock even slightly ahead would mark every job just seen as missed.
  const { data: run } = await admin
    .from("ingestion_runs")
    .insert({ source: board.ats_type, params: { board: board.token, requests: 1 } })
    .select("id, started_at")
    .single();
  const started = run?.started_at ?? new Date().toISOString();
  const finish = (patch: Database["public"]["Tables"]["ingestion_runs"]["Update"]) =>
    run ? admin.from("ingestion_runs").update({ finished_at: new Date().toISOString(), ...patch }).eq("id", run.id) : Promise.resolve();

  try {
    const ats = board.ats_type as AtsType;
    if (!ATS_TYPES.includes(ats)) throw new Error(`unsupported ATS ${board.ats_type}`);
    const postings = await fetchBoard(ats, board.token, board.company ?? board.token, (url) => fetchJson(url));
    const jobs = normalizeAll(postings, countries);
    const counts = await ingest(admin, jobs);
    // Jobs from this board that this crawl didn't see get a miss (closed after 2).
    const { data: missed } = await admin.rpc("mark_board_misses", { p_ats: ats, p_token: board.token, p_since: started });
    await admin.from("ats_boards").update({ last_crawled_at: new Date().toISOString() }).eq("id", board.id);
    await finish({ fetched: postings.length, inserted: counts.inserted, updated: counts.updated, params: { board: board.token, requests: 1, relevant: jobs.length, missed: missed ?? 0 } });
    return { fetched: postings.length, relevant: jobs.length, ...counts, missed: Number(missed ?? 0) };
  } catch (err) {
    await finish({ errors: [{ message: err instanceof Error ? err.message : "unknown error" }] as unknown as Json });
    return { fetched: 0, relevant: 0, inserted: 0, updated: 0, missed: 0, error: err instanceof Error ? err.message : "error" };
  }
}

// ── Aggregators: query planner + caps (BUILD.md §9.3 step 1) ──
export async function requestsToday(admin: Admin, source: string): Promise<number> {
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  const { data } = await admin.from("ingestion_runs").select("params").eq("source", source).gte("started_at", since.toISOString());
  return (data ?? []).reduce((s, r) => s + Number((r.params as { requests?: number } | null)?.requests ?? 0), 0);
}

type AggDeps = { fetchJson: FetchJson; keys: { jsearch?: string; jsearchProvider: "openwebninja" | "rapidapi"; adzunaId?: string; adzunaKey?: string }; caps: { jsearch: number; adzuna: number } };

function aggDepsFromEnv(): AggDeps {
  const e = env();
  return {
    fetchJson: politeFetchJson,
    keys: { jsearch: e.JSEARCH_API_KEY, jsearchProvider: e.JSEARCH_PROVIDER, adzunaId: e.ADZUNA_APP_ID, adzunaKey: e.ADZUNA_APP_KEY },
    caps: { jsearch: e.JSEARCH_DAILY_REQUEST_CAP, adzuna: e.ADZUNA_DAILY_REQUEST_CAP },
  };
}

/** One call per (query, source) while under the daily cap. Every run is recorded, including skipped ones. */
export async function runAggregators(admin: Admin, deps: AggDeps = aggDepsFromEnv()) {
  const prefs = await fetchAll("preferences", (from, to) => admin.from("preferences").select("target_titles, countries, cities, remote_pref").order("user_id").range(from, to));
  const queries = planQueries(prefs as PlannerPrefs[], 60);
  const countries = await activeCountries(admin);
  const summary: Record<string, { calls: number; inserted: number; skipped?: string }> = {};

  for (const source of ["jsearch", "adzuna"] as const) {
    const hasKey = source === "jsearch" ? Boolean(deps.keys.jsearch) : Boolean(deps.keys.adzunaId && deps.keys.adzunaKey);
    summary[source] = { calls: 0, inserted: 0 };
    if (!hasKey) {
      await admin.from("ingestion_runs").insert({ source, params: { requests: 0, planned: queries.length, skipped: "no_api_key" }, finished_at: new Date().toISOString(), errors: [{ message: "disabled: no API key" }] as unknown as Json });
      summary[source].skipped = "no_api_key";
      continue;
    }
    for (const q of queries) {
      if (source === "adzuna" && !ADZUNA_COUNTRIES.has(q.country.toLowerCase())) continue;
      const left = remainingCalls(deps.caps[source], await requestsToday(admin, source));
      if (left <= 0) {
        await admin.from("ingestion_runs").insert({ source, params: { requests: 0, query: q, skipped: "daily_cap" }, finished_at: new Date().toISOString(), errors: [{ message: "daily cap reached" }] as unknown as Json });
        summary[source].skipped = "daily_cap";
        break;
      }
      const r = await runOneQuery(admin, source, q, countries, deps);
      summary[source].calls += 1;
      summary[source].inserted += r.inserted;
    }
  }
  return { queries: queries.length, summary };
}

async function runOneQuery(admin: Admin, source: "jsearch" | "adzuna", q: Query, countries: string[], deps: AggDeps) {
  const { data: run } = await admin.from("ingestion_runs").insert({ source, params: { query: q, requests: 1 } }).select("id").single();
  try {
    let postings: RawPosting[];
    if (source === "jsearch") {
      const ep = JSEARCH_ENDPOINT[deps.keys.jsearchProvider];
      const where = q.remote ? "remote" : q.city ? `in ${q.city}` : "";
      const params = new URLSearchParams({ query: `${q.title} ${where}`.trim(), page: "1", num_pages: "1", country: q.country.toLowerCase(), date_posted: "week", ...(q.remote ? { work_from_home: "true" } : {}) });
      postings = parseJSearch(await deps.fetchJson(`${ep.url}?${params}`, ep.headers(deps.keys.jsearch!)));
    } else {
      const params = new URLSearchParams({ app_id: deps.keys.adzunaId!, app_key: deps.keys.adzunaKey!, what: q.title, results_per_page: "50", max_days_old: "14", "content-type": "application/json", ...(q.city ? { where: q.city } : {}) });
      postings = parseAdzuna(await deps.fetchJson(`https://api.adzuna.com/v1/api/jobs/${q.country.toLowerCase()}/search/1?${params}`), q.country.toLowerCase());
    }
    const jobs = normalizeAll(postings, countries);
    const counts = await ingest(admin, jobs);
    // Board discovery from apply links (BUILD.md §9.2).
    const boards = new Map<string, { ats_type: string; token: string; company: string }>();
    for (const p of postings) {
      const links = (p.raw.apply_links as string[] | undefined) ?? [p.applyUrl];
      for (const l of links) {
        const b = boardFromUrl(l);
        if (b) boards.set(`${b.ats}:${b.token}`, { ats_type: b.ats, token: b.token, company: p.company });
      }
    }
    if (boards.size) {
      await admin.from("ats_boards").upsert([...boards.values()].map((b) => ({ ...b, discovered_from: "jsearch_apply_url", country_hint: q.country })), { onConflict: "ats_type,token", ignoreDuplicates: true });
    }
    if (run) await admin.from("ingestion_runs").update({ finished_at: new Date().toISOString(), fetched: postings.length, ...counts, params: { query: q, requests: 1, discovered_boards: boards.size } }).eq("id", run.id);
    return counts;
  } catch (err) {
    if (run) await admin.from("ingestion_runs").update({ finished_at: new Date().toISOString(), errors: [{ message: err instanceof Error ? err.message : "error" }] as unknown as Json }).eq("id", run.id);
    return { inserted: 0, updated: 0 };
  }
}

// ── Embeddings (BUILD.md §9.3 step 5) ───────────────────
export function jobEmbeddingText(j: { title: string; skills: string[] | null; req: unknown }) {
  const req = (j.req ?? {}) as { must_have_skills?: string[]; responsibilities?: string[] };
  return [j.title, (req.must_have_skills ?? j.skills ?? []).join(", "), (req.responsibilities ?? []).slice(0, 4).join(". ")].filter(Boolean).join("\n");
}

export async function embedJobs(admin: Admin, limit = 400) {
  const { data } = await admin.from("jobs").select("id, title, skills, req").is("embedding", null).eq("is_active", true).limit(limit);
  const rows = data ?? [];
  if (!rows.length) return 0;
  const vectors = await embedTexts(rows.map(jobEmbeddingText));
  for (let i = 0; i < rows.length; i++) await admin.from("jobs").update({ embedding: toVector(vectors[i]) }).eq("id", rows[i].id);
  return rows.length;
}

// ── Matching (BUILD.md §9.4, §9.3 step 7) ───────────────
function yearsFromVault(exps: { start: string; end: string; is_current: boolean }[]): number {
  let months = 0;
  const now = new Date();
  for (const e of exps) {
    if (!e.start) continue;
    const s = new Date(`${e.start.length === 4 ? `${e.start}-01` : e.start}-01`);
    const end = e.is_current || !e.end ? now : new Date(`${e.end.length === 4 ? `${e.end}-12` : e.end}-01`);
    months += Math.max(0, (end.getFullYear() - s.getFullYear()) * 12 + end.getMonth() - s.getMonth());
  }
  return Math.round((months / 12) * 10) / 10;
}

async function ensureProfileEmbedding(admin: Admin, userId: string, text: string) {
  const hash = createHash("sha256").update(text).digest("hex").slice(0, 32);
  const { data } = await admin.from("vault_basics").select("embedding_hash").eq("user_id", userId).maybeSingle();
  if (data?.embedding_hash === hash) return;
  const [vector] = await embedTexts([text]);
  await admin.from("vault_basics").upsert({ user_id: userId, embedding: toVector(vector), embedding_hash: hash });
}

export const MAX_MATCHES_PER_USER = 400;

export async function recomputeMatches(admin: Admin, userId: string) {
  const [{ prefs, saved }, draft] = await Promise.all([loadPreferences(admin, userId), loadConfirmedVault(admin, userId)]);
  if (!saved) return { skipped: "no preferences" };

  const skills = vaultSkills(draft);
  const profileText = [
    prefs.target_titles.join(", "),
    draft.basics.headline,
    skills.shown.join(", "),
    ...draft.experiences.map((e) => `${e.title} ${e.bullets.slice(0, 2).map((b) => b.text).join(" ")}`),
    ...draft.projects.slice(0, 3).map((p) => `${p.name} ${p.tech.join(", ")}`),
  ]
    .filter(Boolean)
    .join("\n");
  try {
    await ensureProfileEmbedding(admin, userId, profileText);
  } catch {
    // Without an embedding the semantic part is neutral; matching still works.
  }

  const profile: MatchProfile = {
    skills: skills.shown,
    reframeSkills: skills.reframe,
    years: prefs.years_experience ?? (draft.experiences.length ? yearsFromVault(draft.experiences) : null),
    seniority: prefs.seniority as Seniority | null,
    countries: prefs.countries,
    cities: prefs.cities,
    remotePref: prefs.remote_pref,
    openToRelocate: prefs.open_to_relocate,
    needsVisa: prefs.needs_visa_sponsorship,
    employmentTypes: prefs.employment_types,
    salaryMin: prefs.salary_min,
    salaryCurrency: prefs.salary_currency,
    targetTitles: prefs.target_titles,
    graduationYear: prefs.graduation_year,
    branch: prefs.branch || null,
    degree: prefs.degree || null,
    cgpa: prefs.cgpa,
  };

  // Every candidate, not just the first 1000 (fetchAll); the function orders by a unique key last, so pages are stable.
  const candidates = await fetchAll("match_candidates", (from, to) => admin.rpc("match_candidates", { p_user: userId, p_countries: prefs.countries, p_limit: 20000 }).range(from, to));

  const excluded: Record<string, number> = {};
  const scored: { job_id: string; score: number; breakdown: unknown }[] = [];
  for (const c of candidates) {
    const r = scoreMatch(profile, c as unknown as MatchJob, Date.now(), { skipFilters: c.added_by === userId });
    if ("excluded" in r) excluded[r.excluded] = (excluded[r.excluded] ?? 0) + 1;
    else scored.push({ job_id: c.id, score: r.score, breakdown: r.breakdown });
  }
  scored.sort((a, b) => b.score - a.score);
  const kept = scored.slice(0, MAX_MATCHES_PER_USER);
  const { error: saveError } = await admin.rpc("replace_matches", { p_user: userId, p: kept as unknown as Json });
  if (saveError) throw new Error(`replace_matches: ${saveError.message}`);
  return { candidates: candidates.length, kept: kept.length, excluded };
}

export async function usersWithPreferences(admin: Admin): Promise<string[]> {
  const data = await fetchAll("preferences", (from, to) => admin.from("preferences").select("user_id").order("user_id").range(from, to));
  return data.map((r) => r.user_id);
}
