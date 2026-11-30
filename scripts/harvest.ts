/**
 * Manual run of the harvester (same code the Inngest functions run, D-024): seed sources, poll the ones that are
 * due, triage new posts, then read up to --read N of them with Groq (free plan).
 * Run: pnpm harvest              (poll + triage + read 20)
 *      pnpm harvest --read 0     (no AI)
 *      pnpm harvest --all        (poll every active source now, not only the due ones)
 * Prints counts only.
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

async function main() {
  const { createAdminClient } = await import("../lib/supabase/admin");
  const { activeCountries } = await import("../lib/jobs/pipeline");
  const { createRobots } = await import("../lib/harvester/http");
  const { readPost, triagePost } = await import("../lib/harvester/pipeline");
  const { pollSource } = await import("../lib/harvester/poll");
  const { harvesterAi, harvesterHttp, pipelineDeps, ROBOTS_AGENT, seedSources } = await import("../lib/harvester/runtime");
  const { SOURCE_KINDS } = await import("../lib/harvester/types");
  type HarvestSource = import("../lib/harvester/types").HarvestSource;

  const arg = (name: string) => process.argv[process.argv.indexOf(name) + 1];
  const readLimit = process.argv.includes("--read") ? Number(arg("--read")) : 20;
  const admin = createAdminClient();
  console.log("seeded:", await seedSources(admin));

  const { fetchAll } = await import("../lib/supabase/paging");
  const { data: due } = process.argv.includes("--all")
    ? { data: await fetchAll("sources", (from, to) => admin.from("sources").select("*").eq("status", "active").order("id").range(from, to)) }
    : await admin.rpc("claim_due_sources", { p_kinds: [...SOURCE_KINDS], p_limit: 200, p_lease_minutes: 20 });
  const countries = await activeCountries(admin);
  const http = harvesterHttp();
  const robots = createRobots(http, ROBOTS_AGENT);
  const polled = await Promise.all((due ?? []).map((s) => pollSource(admin, s as unknown as HarvestSource, { http, robots, countries })));
  console.log(`polled ${polled.length}: ${polled.filter((p) => p.ok).length} ok, ${polled.reduce((s, p) => s + p.newPosts, 0)} new posts, ${polled.reduce((s, p) => s + p.newJobs, 0)} new jobs`);

  const deps = await pipelineDeps(admin, null);
  const counts: Record<string, number> = {};
  for (const post of await deps.store.postsInStage("captured", 1_000)) {
    const r = await triagePost(deps, post);
    counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
  }
  console.log("triage:", counts);

  const run = readLimit > 0 ? await harvesterAi(admin) : null;
  if (!run) return console.log(readLimit > 0 ? "AI off (no GROQ_API_KEY, switched off, or today's allowance used)" : "AI skipped");
  const aiDeps = await pipelineDeps(admin, run);
  const read: Record<string, number> = {};
  let jobs = 0;
  let tokens = 0;
  for (const post of await aiDeps.store.postsInStage("queued_ai", readLimit)) {
    const r = await readPost(aiDeps, post);
    read[r.status] = (read[r.status] ?? 0) + 1;
    jobs += r.jobs;
    tokens += r.tokens;
    if (r.candidates.length) await aiDeps.store.addCandidates(r.candidates.slice(0, 5));
    if (r.status === "stop") break;
    if (tokens > 5_000) await new Promise((res) => setTimeout(res, 20_000)); // stay under 8K tokens a minute
  }
  console.log("read:", read, `→ ${jobs} jobs, ${tokens} Groq tokens`);
}

void main();
