/** Recompute skill demand now (the nightly Inngest job does the same). `pnpm skill-demand` */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

async function main() {
  const { createAdminClient } = await import("../lib/supabase/admin");
  const { refreshSkillDemand } = await import("../lib/insights/store");
  const started = Date.now();
  const res = await refreshSkillDemand(createAdminClient());
  console.log(`skill demand: ${res.jobs} jobs → ${res.rows} rows in ${((Date.now() - started) / 1000).toFixed(1)}s`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
