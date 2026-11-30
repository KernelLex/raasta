/**
 * Performance pass (BUILD.md Phase 12): server response times for the feed and dashboard on a production build.
 * `pnpm build && npx next start -p 3100`, then `pnpm tsx --conditions=react-server scripts/perf.ts`.
 * Uses a synthetic user with preferences and real matches; deletes it afterwards.
 */
import { randomBytes } from "node:crypto";
import { chromium } from "@playwright/test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
const BASE = process.env.PERF_URL ?? "http://localhost:3100";

async function main() {
  const { createAdminClient } = await import("../lib/supabase/admin");
  const { recomputeMatches } = await import("../lib/jobs/pipeline");
  const admin = createAdminClient();
  const email = `raasta-perf-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (error) throw error;
  try {
    await admin.from("profiles").update({ onboarding_step: "done" }).eq("id", u.user.id);
    await admin.from("preferences").upsert({ user_id: u.user.id, target_titles: ["Software Engineer"], countries: ["IN"], cities: ["Bengaluru"], remote_pref: ["onsite", "hybrid", "remote"], seniority: "entry", years_experience: 0, employment_types: ["full_time"] });
    await recomputeMatches(admin, u.user.id);

    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`${BASE}/login`);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard$/);
    const cookie = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
    await browser.close();

    const { data: top } = await admin.from("job_matches").select("job_id").eq("user_id", u.user.id).order("score", { ascending: false }).limit(1).maybeSingle();
    const pages = ["/dashboard", "/jobs", "/jobs?setup=remote", ...(top ? [`/jobs/${top.job_id}`, `/jobs/${top.job_id}/apply`] : []), "/resumes", "/applications", "/interview", "/insights", "/score", "/vault", "/settings", "/"];
    for (const path of pages) {
      const times: number[] = [];
      for (let i = 0; i < 6; i++) {
        const t = performance.now();
        const res = await fetch(`${BASE}${path}`, { headers: { cookie }, redirect: "manual" });
        await res.text();
        times.push(performance.now() - t);
      }
      const warm = times.slice(1).sort((a, b) => a - b);
      console.log(`${path.padEnd(20)} first ${times[0].toFixed(0)} ms · warm median ${warm[Math.floor(warm.length / 2)].toFixed(0)} ms · warm max ${warm.at(-1)!.toFixed(0)} ms`);
    }
  } finally {
    await admin.auth.admin.deleteUser(u.user.id);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
