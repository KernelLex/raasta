/**
 * Manual run of the job pipeline (same code Inngest runs): crawl every active board, embed new jobs,
 * expire old ones, then recompute matches for every user with preferences.
 * Run: pnpm crawl            (all boards)
 *      pnpm crawl --no-match (skip matching)
 */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

async function main() {
  const { createAdminClient } = await import("../lib/supabase/admin");
  const { activeCountries, crawlBoard, embedJobs, recomputeMatches, usersWithPreferences } = await import("../lib/jobs/pipeline");
  const admin = createAdminClient();
  const countries = await activeCountries(admin);
  const { fetchAll } = await import("../lib/supabase/paging");
  const boards = await fetchAll("ats_boards", (from, to) => admin.from("ats_boards").select("id, company, ats_type, token").eq("active", true).order("id").range(from, to));
  console.log(`crawling ${boards.length} boards for ${countries.join(", ")} + remote`);

  const totals = { fetched: 0, relevant: 0, inserted: 0, updated: 0, missed: 0, errors: 0 };
  const queue = [...boards];
  const worker = async () => {
    for (let b = queue.shift(); b; b = queue.shift()) {
      const r = await crawlBoard(admin, b, countries);
      totals.fetched += r.fetched;
      totals.relevant += r.relevant;
      totals.inserted += r.inserted;
      totals.updated += r.updated;
      totals.missed += r.missed;
      if ("error" in r) {
        totals.errors++;
        console.log(`  ✗ ${b.ats_type}:${b.token} ${r.error}`);
      }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log("crawl:", totals);

  const { data: expired } = await admin.rpc("expire_old_jobs");
  console.log("expired (>45 days):", expired);

  let embedded = 0;
  for (let n = await embedJobs(admin, 400); n > 0; n = await embedJobs(admin, 400)) embedded += n;
  console.log("embedded:", embedded);

  if (!process.argv.includes("--no-match")) {
    for (const userId of await usersWithPreferences(admin)) console.log("matches", userId.slice(0, 8), await recomputeMatches(admin, userId));
  }
}

void main();
