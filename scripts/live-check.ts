/**
 * End-to-end check of every section of the live site, as a brand-new synthetic user (the "intern" fixture resume).
 * Realtime WebSockets are blocked on purpose, so every progress screen has to work through the polling fallback.
 * The user deletes itself at the end through Settings → Delete my account (the deletion flow is part of the check).
 *
 *   pnpm tsx --conditions=react-server scripts/live-check.ts
 *   LIVE_URL=https://… (default the production site) · LIVE_CHECK_OUT=<folder for failure screenshots>
 *   LIVE_CHECK_KEEP=1 keeps the user (skips deletion) and writes its sign-in to <out>/user.json, for screenshots
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

const BASE = process.env.LIVE_URL ?? "https://raasta-silk.vercel.app";
const OUT = process.env.LIVE_CHECK_OUT ?? path.resolve(".live-check");
const ERROR_TEXT = /Application error|Something went wrong|This page could not be found|Internal Server Error|couldn.t load|Unhandled Runtime Error/i;
type Result = { section: string; check: string; ok: boolean; seconds: number; note: string };
const results: Result[] = [];

async function main() {
  mkdirSync(OUT, { recursive: true });
  const { createClient } = await import("@supabase/supabase-js");
  const { chromium } = await import("@playwright/test");
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
  const email = `raasta-test-live-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: created, error: createErr } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Rohan Mehta" } });
  if (createErr || !created.user) throw new Error(`createUser: ${createErr?.message}`);
  const userId = created.user.id;
  const keep = process.env.LIVE_CHECK_KEEP === "1";
  if (keep) writeFileSync(path.join(OUT, "user.json"), JSON.stringify({ email, password, userId }));

  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  // Simulate a network that blocks WebSockets: Realtime never connects, so progress must come from polling.
  await ctx.routeWebSocket(/\/realtime\/v1\//, (ws) => ws.close());
  const page = await ctx.newPage();
  const consoleErrors: string[] = [];
  const serverErrors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text().slice(0, 160)); });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message.slice(0, 160)}`));
  page.on("response", (r) => { if (r.status() >= 500) serverErrors.push(`${r.status()} ${new URL(r.url()).pathname}`); });

  const step = async (section: string, check: string, fn: () => Promise<string | void>) => {
    const started = Date.now();
    const c0 = consoleErrors.length, s0 = serverErrors.length;
    try {
      const note = (await fn()) ?? "";
      const newServer = serverErrors.slice(s0);
      const newConsole = consoleErrors.slice(c0).filter((e) => !/realtime|websocket|WebSocket/i.test(e)); // blocked on purpose
      const ok = newServer.length === 0;
      results.push({ section, check, ok, seconds: (Date.now() - started) / 1000, note: [note, newServer.length ? `server errors: ${newServer.join(", ")}` : "", newConsole.length ? `console: ${newConsole.slice(0, 2).join(" | ")}` : ""].filter(Boolean).join(" · ") });
    } catch (err) {
      const file = path.join(OUT, `${section}-${check}`.replace(/[^a-z0-9-]+/gi, "_") + ".png");
      await page.screenshot({ path: file }).catch(() => {});
      results.push({ section, check, ok: false, seconds: (Date.now() - started) / 1000, note: `${String(err).split("\n")[0].slice(0, 220)} (screenshot: ${path.basename(file)})` });
    }
    const r = results[results.length - 1];
    console.log(`${r.ok ? "PASS" : "FAIL"}  ${section} › ${check}  (${r.seconds.toFixed(1)} s)${r.note ? "  " + r.note : ""}`);
  };
  const visit = async (p: string) => {
    const res = await page.goto(`${BASE}${p}`, { waitUntil: "domcontentloaded" });
    await page.waitForLoadState("networkidle", { timeout: 20_000 }).catch(() => {});
    const status = res?.status() ?? 0;
    if (status >= 400) throw new Error(`HTTP ${status}`);
    const body = await page.locator("body").innerText();
    const m = body.match(ERROR_TEXT);
    if (m) throw new Error(`error text on page: "${m[0]}"`);
    return body;
  };
  const button = (name: string | RegExp) => page.getByRole("button", { name }).first();
  const textAppears = (re: RegExp, timeout: number) => page.waitForFunction((src) => { const values = [...document.querySelectorAll("input, textarea")].map((e) => (e as HTMLInputElement).value).join(" "); return new RegExp(src, "i").test(document.body.innerText + " " + values); }, re.source, { timeout });

  let jobId = "";
  let company = "";
  try {
    // ── Sign in ───────────────────────────────────────────────────────────
    await step("auth", "sign in with email and password", async () => {
      await visit("/login");
      await page.fill('input[name="email"]', email);
      await page.fill('input[name="password"]', password);
      await page.click('button[type="submit"]');
      await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30_000 });
      return `landed on ${new URL(page.url()).pathname}`;
    });

    // ── Onboarding (Realtime blocked) ─────────────────────────────────────
    await step("onboarding", "upload resume → review (polling, no Realtime)", async () => {
      await visit("/onboarding");
      const t = Date.now();
      await page.setInputFiles('input[type="file"]', path.resolve("tests/fixtures/resumes/intern.pdf"));
      await page.waitForURL(/\/onboarding\/review\//, { timeout: 180_000 });
      return `parsed in ${((Date.now() - t) / 1000).toFixed(0)} s`;
    });
    await step("onboarding", "save to vault → missing info", async () => {
      await button("Save to my vault").click();
      await page.waitForURL(/\/onboarding\/(missing|preferences)/, { timeout: 30_000 });
    });
    await step("onboarding", "preferences → dashboard", async () => {
      await visit("/onboarding/preferences");
      await button("+ Backend Developer").click();
      await button("Entry level / fresher").click();
      if (await page.locator("#years").count()) await page.fill("#years", "0");
      await page.fill('input[placeholder="e.g. Bengaluru"]', "Pune");
      await page.keyboard.press("Enter");
      await button("Save and finish").click();
      await page.waitForURL(/\/dashboard/, { timeout: 30_000 });
    });

    // ── Jobs ──────────────────────────────────────────────────────────────
    await step("jobs", "matches appear after saving preferences", async () => {
      const t = Date.now();
      for (;;) {
        await visit("/jobs");
        const links = await page.locator('main a[href^="/jobs/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!).filter((h) => /^\/jobs\/[0-9a-f-]{36}$/.test(h)));
        if (links.length) {
          jobId = links[0].split("/").pop()!;
          return `${links.length}+ matches after ${((Date.now() - t) / 1000).toFixed(0)} s`;
        }
        if (Date.now() - t > 180_000) throw new Error("no matches after 3 minutes");
        await page.waitForTimeout(10_000);
      }
    });
    await step("jobs", "job detail page", async () => {
      const body = await visit(`/jobs/${jobId}`);
      company = (await page.locator("main").innerText()).split("\n").map((l) => l.trim()).find((l) => / · /.test(l))?.split(" · ")[0] ?? "";
      if (!/Tailor my resume/.test(body)) throw new Error("no Tailor button");
      return company ? `company: ${company}` : "";
    });
    await step("jobs", "save (bookmark) a job", async () => {
      await button(/^Save$/).click();
      await page.waitForTimeout(2_000);
      await visit(`/jobs/${jobId}`);
      if (!(await page.getByRole("button", { name: /^(Saved|Unsave)$/ }).count())) return "saved (no visible state change on the detail page)";
    });
    await step("applications", "add an application manually → tracker", async () => {
      await visit("/applications");
      await button(/Add manually/).click();
      await page.getByLabel("Company").fill("Synthetic Labs");
      await page.getByLabel("Role").fill("Backend Intern");
      await button("Add as applied").click();
      await textAppears(/Synthetic Labs/, 20_000);
    });

    // ── Tailor ────────────────────────────────────────────────────────────
    await step("tailor", "make a tailored resume", async () => {
      await visit(`/tailor/new?job=${jobId}`);
      await button("Make my resume").click();
      await page.waitForURL(/\/tailor\/[0-9a-f-]{36}/, { timeout: 300_000 });
      return new URL(page.url()).pathname;
    });
    await step("tailor", "show source + PDF/DOCX downloads", async () => {
      await page.waitForLoadState("networkidle").catch(() => {});
      if (!(await page.getByRole("button", { name: "Show source" }).count())) throw new Error("no Show source buttons");
      const hrefs = await page.locator('a[href^="/api/render/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
      const codes = [];
      for (const h of hrefs.slice(0, 2)) codes.push(`${h.split("/").pop()} ${(await page.request.get(`${BASE}${h}`)).status()}`);
      if (!codes.length) throw new Error("no download links");
      if (codes.some((c) => !/ (200|409)$/.test(c))) throw new Error(`downloads: ${codes.join(", ")}`);
      return codes.join(", ") + " (409 = waiting for approval of unverified points, by design)";
    });

    // ── Application kit ───────────────────────────────────────────────────
    await step("apply", "cover letter", async () => {
      await visit(`/jobs/${jobId}/apply`);
      await button("Write my cover letter").click();
      await textAppears(/Dear /, 180_000);
    });
    await step("apply", "application answers", async () => {
      const b = button("Draft answers for this job");
      if (!(await b.count())) return "no questions found for this job (button absent)";
      await b.click();
      await page.waitForTimeout(3_000);
      await page.waitForFunction(() => !/Drafting|Writing/i.test(document.body.innerText), undefined, { timeout: 120_000 });
    });
    await step("apply", "cold email + LinkedIn note", async () => {
      await button("Write my messages").click();
      await textAppears(/Subject/, 180_000);
    });

    // ── Interview prep ────────────────────────────────────────────────────
    await step("prep", "company research", async () => {
      await visit(`/jobs/${jobId}/prep`);
      const b = button(/^Research /);
      if (!(await b.count())) return "research already cached";
      await b.click();
      await textAppears(/What they do/, 240_000);
    });
    await step("prep", "interview prep", async () => {
      const b = button("Prepare me for this interview");
      await b.click();
      await page.waitForFunction(() => !document.body.innerText.includes("Prepare me for this interview") && !/Reading about the company|Starting…/.test(document.body.innerText), undefined, { timeout: 300_000 });
      await visit(`/jobs/${jobId}/prep`);
      if (!(await page.locator("#prep-questions option").count())) throw new Error("prep finished but no practice questions");
    });
    await step("prep", "practice answer feedback", async () => {
      const q = page.getByPlaceholder("Pick one from above or type your own");
      if (!(await q.inputValue())) await q.fill("Tell me about a performance problem you solved.");
      const box = page.getByPlaceholder(/Answer as you would in the interview/);
      if (!(await box.count())) throw new Error("no practice answer box");
      await box.fill("At my internship I added Redis caching to a Spring Boot reporting service, which cut report generation from 9 minutes to 2 minutes for 40 analysts.");
      await button("Get feedback").click();
      await page.getByRole("button", { name: "Get feedback" }).waitFor({ state: "visible", timeout: 120_000 });
      await textAppears(/On point/, 120_000);
    });

    // ── Other sections ────────────────────────────────────────────────────
    for (const [section, p, must] of [
      ["dashboard", "/dashboard", /Resume score|Top matches/],
      ["resumes", "/resumes", /Resume|Tailored/],
      ["score", "/score", /score/i],
      ["vault", "/vault", /Experience|Projects/],
      ["applications", "/applications", /Saved|Applied/],
      ["interviews", "/interview", /Interview/],
      ["insights", "/insights", /Insight|skill|market/i],
      ["settings", "/settings", /Export my data/],
      ["add job", "/jobs/new", /Job link|Job description/],
      ["public", "/", /Raasta/],
      ["public", "/privacy", /Privacy/],
      ["public", "/terms", /Terms/],
      ["public", "/bot", /RaastaBot/],
    ] as const) {
      await step(section, `page ${p}`, async () => {
        const body = await visit(p);
        if (!must.test(body)) throw new Error(`expected text ${must} not found`);
        const buttons = await page.locator("main button:visible").evaluateAll((bs) => bs.map((b) => (b.textContent ?? "").trim()).filter(Boolean).slice(0, 8));
        return buttons.length ? `buttons: ${buttons.join(" | ")}` : "";
      });
    }

    await step("insights", "run the insight tasks on the page", async () => {
      await visit("/insights");
      const names = await page.locator("main button.bg-primary:visible, main button:visible").evaluateAll((bs) => [...new Set(bs.map((b) => (b.textContent ?? "").trim()).filter((t) => /^(Show|Get|Make|Build|Check|Find|See|Run|Explain|Create)/i.test(t)))]);
      const done = [];
      for (const n of names.slice(0, 3)) {
        await button(n).click();
        await page.waitForTimeout(3_000);
        await page.waitForFunction((label) => ![...document.querySelectorAll("button")].some((b) => b.textContent?.trim() === label) || !document.querySelector('[role="status"]'), n, { timeout: 240_000 }).catch(() => {});
        const failed = await page.locator('[role="status"] .text-destructive, p.text-destructive').count();
        done.push(`${n}${failed ? " (failed)" : ""}`);
      }
      if (done.some((d) => d.includes("failed"))) throw new Error(done.join(", "));
      return done.length ? `ran: ${done.join(", ")}` : "no runnable insight buttons";
    });

    await step("add job", "add a job from a link", async () => {
      const { data } = await admin.from("jobs").select("apply_url").or("apply_url.ilike.*greenhouse.io*,apply_url.ilike.*jobs.lever.co*,apply_url.ilike.*ashbyhq.com*").limit(1);
      const url = data?.[0]?.apply_url;
      if (!url) return "no ATS job link available to test";
      await visit("/jobs/new");
      await page.getByLabel("Job link").fill(url);
      await page.locator("main button.bg-primary").first().click();
      await page.waitForURL(/\/jobs\/[0-9a-f-]{36}/, { timeout: 240_000 });
      return `added ${new URL(url).hostname}`;
    });

    await step("settings", "export my data", async () => {
      const res = await page.request.get(`${BASE}/api/export`);
      if (res.status() !== 200) throw new Error(`HTTP ${res.status()}`);
      const buf = await res.body();
      if (buf.subarray(0, 2).toString() !== "PK") throw new Error("export is not a zip");
      return `zip, ${(buf.length / 1024).toFixed(0)} KB`;
    });
    await step("extension", "API refuses requests without a token", async () => {
      const res = await page.request.get(`${BASE}/api/extension/me`);
      if (res.status() !== 401) throw new Error(`expected 401, got ${res.status()}`);
    });

    await step("admin", "admin dashboard (role admin)", async () => {
      await admin.from("profiles").update({ role: "admin" }).eq("id", userId);
      const body = await visit("/admin");
      if (!/Admin/.test(body) || !/Harvester/i.test(body)) throw new Error("admin page missing sections");
    });

    if (!keep) await step("settings", "delete my account", async () => {
      await admin.from("profiles").update({ role: "user" }).eq("id", userId);
      await visit("/settings");
      await page.locator("summary", { hasText: "Delete my account" }).click();
      await page.locator('details[open] input[autocomplete="off"]').fill(email);
      await page.locator("details[open]").getByRole("button", { name: /Delete my account/ }).click();
      await page.waitForURL((u) => !u.pathname.startsWith("/settings"), { timeout: 60_000 });
      const { data } = await admin.auth.admin.getUserById(userId);
      if (data.user) throw new Error("user still exists after deletion");
    });
  } finally {
    await browser.close();
    const { data } = await admin.auth.admin.getUserById(userId);
    if (data.user && !keep) await admin.auth.admin.deleteUser(userId); // in case the deletion step failed
    writeFileSync(path.join(OUT, "results.json"), JSON.stringify(results, null, 2));
    const failed = results.filter((r) => !r.ok);
    console.log(`\n${results.length - failed.length}/${results.length} checks passed${failed.length ? ` · failed: ${failed.map((f) => `${f.section} › ${f.check}`).join("; ")}` : ""}`);
  }
}

void main();
