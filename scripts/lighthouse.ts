/**
 * Lighthouse on the landing page and the signed-in dashboard (BUILD.md Phase 12: ≥ 90).
 * `pnpm build && npx next start -p 3100`, then `pnpm tsx --conditions=react-server scripts/lighthouse.ts`.
 * Uses Playwright's Chromium; a synthetic user for the dashboard, deleted afterwards. Mobile emulation (Lighthouse default).
 */
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });
const BASE = process.env.PERF_URL ?? "http://localhost:3100";

async function main() {
  const { createAdminClient } = await import("../lib/supabase/admin");
  const admin = createAdminClient();
  const email = `raasta-lh-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Lighthouse Tester" } });
  if (error) throw error;
  const dir = mkdtempSync(path.join(tmpdir(), "raasta-lh-"));
  try {
    await admin.from("profiles").update({ onboarding_step: "done" }).eq("id", u.user.id);
    await admin.from("preferences").upsert({ user_id: u.user.id, target_titles: ["Software Engineer"], countries: ["IN"], cities: [], remote_pref: ["onsite", "hybrid", "remote"], seniority: "entry", years_experience: 0, employment_types: ["full_time"] });
    const browser = await chromium.launch();
    const page = await browser.newPage();
    await page.goto(`${BASE}/login`);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard$/);
    const cookie = (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ");
    await browser.close();
    const headers = path.join(dir, "headers.json");
    writeFileSync(headers, JSON.stringify({ Cookie: cookie }));

    for (const [name, url, extra] of [["landing", `${BASE}/`, []], ["dashboard", `${BASE}/dashboard`, [`--extra-headers=${headers}`]]] as const) {
      const out = path.join(dir, `${name}.json`);
      execFileSync(
        "npx",
        ["--yes", "lighthouse@12", url, "--quiet", "--output=json", `--output-path=${out}`, "--chrome-flags=--headless=new --no-sandbox", "--only-categories=performance,accessibility,best-practices,seo", ...extra],
        { stdio: "inherit", shell: true, env: { ...process.env, CHROME_PATH: chromium.executablePath() } },
      );
      const r = JSON.parse(readFileSync(out, "utf8")) as { categories: Record<string, { score: number }>; audits: Record<string, { displayValue?: string; score: number | null; title: string }> };
      const scores = Object.entries(r.categories).map(([k, v]) => `${k} ${Math.round(v.score * 100)}`).join(" · ");
      console.log(`${name}: ${scores} | LCP ${r.audits["largest-contentful-paint"]?.displayValue} · CLS ${r.audits["cumulative-layout-shift"]?.displayValue} · TBT ${r.audits["total-blocking-time"]?.displayValue}`);
      const failing = Object.values(r.audits).filter((a) => a.score !== null && a.score < 0.9 && !/^(Avoid|Reduce|Minimize|Serve|Eliminate|Properly)/.test(a.title)).map((a) => a.title);
      if (failing.length) console.log(`  below 0.9: ${failing.slice(0, 12).join(" | ")}`);
    }
  } finally {
    await admin.auth.admin.deleteUser(u.user.id);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
