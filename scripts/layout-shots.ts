/**
 * Screenshots of every main page at several widths, signed in as a kept live-check user, for checking layouts.
 *   LIVE_CHECK_KEEP=1 pnpm tsx --conditions=react-server scripts/live-check.ts   (makes .live-check/user.json)
 *   pnpm tsx --conditions=react-server scripts/layout-shots.ts [baseUrl] [widths, e.g. 1920,1440,390]
 * Writes .live-check/layout/<width>-<page>.png. Light theme unless SHOT_THEME=dark.
 */
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

const BASE = process.argv[2] ?? "http://localhost:3000";
const WIDTHS = (process.argv[3] ?? "1920,1440,390").split(",").map(Number);
const OUT = path.resolve(".live-check/layout");

async function main() {
  const { chromium } = await import("@playwright/test");
  const user = JSON.parse(readFileSync(".live-check/user.json", "utf8")) as { email: string; password: string };
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const width of WIDTHS) {
    const ctx = await browser.newContext({ viewport: { width, height: width < 600 ? 844 : 1080 }, deviceScaleFactor: 1, colorScheme: process.env.SHOT_THEME === "dark" ? "dark" : "light" });
    const page = await ctx.newPage();
    await page.goto(`${BASE}/login`);
    await page.fill('input[name="email"]', user.email);
    await page.fill('input[name="password"]', user.password);
    await page.click('button[type="submit"]');
    await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60_000 });
    await page.goto(`${BASE}/jobs`);
    const jobId = (await page.locator('main a[href^="/jobs/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!).find((h) => /^\/jobs\/[0-9a-f-]{36}$/.test(h)) ?? "")).split("/").pop();
    const resumes = await (async () => { await page.goto(`${BASE}/resumes`); return page.locator('main a[href^="/tailor/"]').first().getAttribute("href").catch(() => null); })();
    const pages: [string, string][] = [
      ["dashboard", "/dashboard"], ["jobs", "/jobs"], ["job", `/jobs/${jobId}`], ["apply", `/jobs/${jobId}/apply`], ["prep", `/jobs/${jobId}/prep`],
      ["resumes", "/resumes"], ["tailor", resumes ?? "/resumes"], ["score", "/score"], ["vault", "/vault"], ["applications", "/applications"],
      ["interviews", "/interview"], ["insights", "/insights"], ["settings", "/settings"], ["newjob", "/jobs/new"],
    ];
    for (const [name, p] of pages) {
      await page.goto(`${BASE}${p}`, { waitUntil: "domcontentloaded" });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      await page.waitForTimeout(600);
      await page.screenshot({ path: path.join(OUT, `${width}-${name}.png`), fullPage: name !== "tailor" });
    }
    console.log(`${width}px: ${pages.length} pages`);
    await ctx.close();
  }
  await browser.close();
}

void main();
