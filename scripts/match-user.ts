/** Recompute one user's job matches now (same code as the Inngest match-user function). Run: pnpm match-user <userId> */
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

async function main() {
  const userId = process.argv[2];
  if (!userId) throw new Error("usage: match-user <userId>");
  const { createAdminClient } = await import("../lib/supabase/admin");
  const { recomputeMatches } = await import("../lib/jobs/pipeline");
  console.log(JSON.stringify(await recomputeMatches(createAdminClient(), userId)));
}

void main();
