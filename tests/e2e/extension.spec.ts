import { execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium, expect, test, type BrowserContext, type Page, type Worker } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { masterResume } from "@/lib/resume/master";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

/**
 * Phase 6 acceptance (BUILD.md §12.3): the built extension in real Chromium, on saved ATS form fixtures served at
 * the real ATS URLs, talking to the dev server. Fills standard fields + resume, never submits, does nothing on
 * LinkedIn, and logs the application after the USER submits. No AI calls.
 */
const ROOT = path.resolve(__dirname, "../..");
const EXT = path.join(ROOT, "extension/.output/chrome-mv3");
const APP = "http://localhost:3000";
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;

const URLS = {
  greenhouse: "https://job-boards.greenhouse.io/raastasynthetic/jobs/4000001",
  lever: "https://jobs.lever.co/raastasynthetic/11111111-2222-4333-8444-555555555555/apply",
  ashby: "https://jobs.ashbyhq.com/raastasynthetic/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee/application",
  linkedin: "https://www.linkedin.com/jobs/view/4000001/",
};
const fixture = (name: string) => readFileSync(path.join(ROOT, "tests/fixtures/ats", name), "utf8");

let context: BrowserContext;
let sw: Worker;
let extId = "";
let userId = "";
const jobs: Record<string, { id: string; versionId: string }> = {};

test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

test.beforeAll(async () => {
  execSync("pnpm --filter @raasta/extension build", { cwd: ROOT, stdio: "ignore" });

  // A synthetic user with a vault, standard answers, three jobs and a ready resume version for each.
  const email = `raasta-e2e-ext-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Asha Verma" } });
  if (error) throw error;
  userId = u.user.id;
  process.env.E2E_EXT_EMAIL = email;
  process.env.E2E_EXT_PASSWORD = password;
  await admin.from("vault_basics").upsert({
    user_id: userId,
    full_name: "Asha Verma",
    email: "asha.verma@example.com",
    phone: "+91 98765 43210",
    location: "Pune, Maharashtra",
    links: [
      { label: "LinkedIn", url: "https://www.linkedin.com/in/asha-verma-example" },
      { label: "GitHub", url: "https://github.com/asha-example" },
    ],
    application_defaults: { notice_period: "Immediate joiner", expected_pay: "8–10 LPA", current_pay: "", work_authorization: "No, I don't need sponsorship", relocation: "Yes, anywhere in India", earliest_start: "June 2027" },
  });
  await admin.from("experiences").insert({ user_id: userId, company: "Synthetic Labs", title: "Software Engineering Intern", is_current: true, source: "manual" });

  const d = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
  for (const x of [...d.experiences, ...d.projects]) {
    x.id = crypto.randomUUID();
    for (const b of x.bullets) b.id = crypto.randomUUID();
  }
  const doc = masterResume(d);
  const provenance = Object.fromEntries([...doc.experience, ...doc.projects].flatMap((x) => x.bullets).map((b) => [b.id, { source_ids: b.source_bullet_ids, status: "ok", reasons: [] }]));
  const defs = [
    { ats: "greenhouse", jobId: "4000001", title: "Software Engineer Intern", url: URLS.greenhouse },
    { ats: "lever", jobId: "11111111-2222-4333-8444-555555555555", title: "Backend Developer", url: URLS.lever.replace(/\/apply$/, "") },
    { ats: "ashby", jobId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", title: "Data Analyst", url: URLS.ashby.replace(/\/application$/, "") },
  ];
  for (const j of defs) {
    const { data: job, error: jobErr } = await admin
      .from("jobs")
      .insert({ source: "user", source_job_id: j.jobId, dedupe_key: `user:${userId}:e2e-${j.ats}`, added_by: userId, title: j.title, company: "Synthetic Fintech", ats_type: j.ats, ats_board_token: "raastasynthetic", apply_url: j.url, apply_priority: 3, is_active: true, sources: ["user"], country: "IN", description: "Synthetic job for the extension test." })
      .select("id")
      .single();
    if (jobErr) throw jobErr;
    const { data: v } = await admin
      .from("resume_versions")
      .insert({ user_id: userId, job_id: job!.id, kind: "tailored", title: `${j.title} · Synthetic Fintech`, template: "classic", doc, provenance, status: "ready", ats_score: 74, score_before: 61, page_count: 1, job_snapshot: { title: j.title, company: "Synthetic Fintech", country: "IN", req: null } })
      .select("id")
      .single();
    jobs[j.ats] = { id: job!.id, versionId: v!.id };
    // Phase 8: a ready cover letter for the Greenhouse job (the form has a cover letter upload).
    if (j.ats === "greenhouse")
      await admin.from("generated_docs").insert({ user_id: userId, job_id: job!.id, type: "cover_letter", content: { version: 1, tone: "warm", resumeVersionId: v!.id, name: "Asha Verma", greeting: "Dear Hiring Team,", paragraphs: ["I'd like to apply for the internship.", "I built web apps in React.", "Thanks for reading."], sign_off: "Best regards,", issues: [], approved: false, edited: false } });
  }

  context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  // Saved ATS fixtures served at the real ATS addresses (the content script matches by URL).
  await context.route(/^https:\/\/(job-boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com|www\.linkedin\.com)\//, (route) => {
    const url = new URL(route.request().url());
    const html = (body: string) => route.fulfill({ status: 200, contentType: "text/html", body });
    if (url.pathname === "/__fixtures/instrument.js") return route.fulfill({ status: 200, contentType: "text/javascript", body: fixture("instrument.js") });
    if (url.hostname === "job-boards.greenhouse.io") return html(fixture(url.pathname.endsWith("/confirmation") ? "greenhouse-confirmation.html" : "greenhouse.html"));
    if (url.hostname === "jobs.lever.co") return html(fixture(url.pathname.endsWith("/thanks") ? "lever-thanks.html" : "lever.html"));
    if (url.hostname === "jobs.ashbyhq.com") return html(fixture("ashby.html"));
    return html(fixture("greenhouse.html")); // LinkedIn: the same form, which the extension must ignore
  });
  [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent("serviceworker");
  extId = new URL(sw.url()).host;
});

test.afterAll(async () => {
  await context?.close();
  if (userId) {
    await admin.from("jobs").delete().eq("added_by", userId);
    await admin.auth.admin.deleteUser(userId);
  }
});

// Runs inside the extension's service worker, where `chrome` exists.
type ChromeTabs = { chrome: { tabs: { query(q: { url: string }): Promise<{ id?: number }[]> } } };
const tabIdFor = (url: string) => sw.evaluate(async (u) => (await (globalThis as unknown as ChromeTabs).chrome.tabs.query({ url: u }))[0]?.id ?? null, url);

async function openPanel(url: string): Promise<Page> {
  const tabId = await tabIdFor(url);
  expect(tabId).not.toBeNull();
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/sidepanel.html?tab=${tabId}`);
  return panel;
}

test("connect with a token from Settings", async () => {
  const page = await context.newPage();
  await page.goto(`${APP}/login`);
  await page.getByLabel("Email").fill(process.env.E2E_EXT_EMAIL!);
  await page.getByLabel("Password").fill(process.env.E2E_EXT_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(`${APP}/settings#extension`);
  await page.getByRole("button", { name: "Generate extension token" }).click();
  const token = (await page.getByTestId("extension-token").textContent())!.trim();
  expect(token).toMatch(/^rst_/);
  if (shots) await page.screenshot({ path: `${shots}/settings-extension.png`, fullPage: true });

  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.getByLabel("Extension token").fill(`rst_${randomBytes(32).toString("base64url")}`);
  await popup.getByRole("button", { name: "Connect" }).click();
  await expect(popup.getByText(/revoked or doesn't exist/)).toBeVisible();
  await popup.getByLabel("Extension token").fill(token);
  await popup.getByRole("button", { name: "Connect" }).click();
  await expect(popup.getByText("Connected as Asha")).toBeVisible();
  if (shots) await popup.screenshot({ path: `${shots}/popup.png` });
  await popup.close();
  await page.close();
});

test("Greenhouse: fills standard fields + resume, leaves EEO and consent alone, never submits; logs after the user submits", async () => {
  const page = await context.newPage();
  await page.goto(URLS.greenhouse);
  await expect(page.locator("html")).toHaveAttribute("data-raasta", "ready");
  const panel = await openPanel(URLS.greenhouse);
  await expect(panel.getByRole("heading", { name: "Software Engineer Intern" })).toBeVisible({ timeout: 30_000 });
  await expect(panel.getByLabel("Resume to attach")).toHaveValue(jobs.greenhouse.versionId);
  await expect(panel.getByLabel("First name")).toHaveValue("Asha");
  await expect(panel.getByLabel("What is your notice period?")).toHaveValue("Immediate joiner");
  await expect(panel.getByRole("note")).toContainText("Gender, Race, Veteran Status, Disability Status: answer these yourself on the page.");
  await panel.getByLabel("Why do you want to work at Synthetic Fintech?").fill("I want to build payment tools for small shops.");
  await panel.getByRole("button", { name: "Fill the form" }).click();
  await expect(panel.getByText("Your cover letter for this job will be attached too.")).toBeVisible();
  await panel.getByRole("button", { name: "Fill the form" }).waitFor();
  await expect(panel.getByText(/Filled \d+ fields and attached your resume and cover letter/)).toBeVisible({ timeout: 30_000 });
  if (shots) await panel.screenshot({ path: `${shots}/sidepanel.png`, fullPage: true });

  const v = (sel: string) => page.locator(sel).inputValue();
  expect(await v("#first_name")).toBe("Asha");
  expect(await v("#last_name")).toBe("Verma");
  expect(await v("#email")).toBe("asha.verma@example.com");
  expect(await v("#phone")).toBe("+91 98765 43210");
  expect(await v("#question_101")).toBe(""); // website: none in the vault, so nothing is guessed
  expect(await v("#question_102")).toBe("https://www.linkedin.com/in/asha-verma-example");
  expect(await v("#question_104")).toBe("Pune, Maharashtra");
  expect(await v("#question_105")).toBe("Synthetic Labs");
  expect(await v("#question_106")).toBe("Software Engineering Intern");
  expect(await v("#question_107")).toBe("Immediate joiner");
  expect(await v("#question_108")).toBe("I want to build payment tools for small shops.");
  // The page's own listeners saw the input events (React-style forms pick the values up).
  await expect(page.locator("#first_name")).toHaveAttribute("data-seen", "Asha");
  // Resume attached as a real PDF file.
  await expect(page.locator("#resume")).toHaveAttribute("data-seen", /\.pdf:\d{4,}$/);
  const file = await page.locator("#resume").evaluate((el: HTMLInputElement) => ({ name: el.files?.[0]?.name, type: el.files?.[0]?.type, size: el.files?.[0]?.size }));
  expect(file).toMatchObject({ type: "application/pdf" });
  expect(file.name).toMatch(/\.pdf$/);
  expect(file.size).toBeGreaterThan(1000);
  // Cover letter (Phase 8) attached as its own PDF.
  const letter = await page.locator("#cover_letter").evaluate((el: HTMLInputElement) => ({ name: el.files?.[0]?.name ?? "", type: el.files?.[0]?.type, size: el.files?.[0]?.size ?? 0 }));
  expect(letter).toMatchObject({ type: "application/pdf" });
  expect(letter.name).toMatch(/Cover letter.*\.pdf$/);
  expect(letter.size).toBeGreaterThan(500);
  // Untouched: dropdown widgets, EEO, consent.
  for (const sel of ["#country", "#gender", "#race", "#veteran_status", "#disability_status"]) expect(await v(sel)).toBe("");
  expect(await page.locator('input[name="question_109[]"]').isChecked()).toBe(false);
  // Never submitted: no submit event, no submit click, still on the form.
  const body = await page.locator("body").evaluate((b) => ({ ...b.dataset }));
  expect(body.submitEvents ?? "0").toBe("0");
  expect(body.submitClicks ?? "0").toBe("0");
  expect(body.untrusted ?? "0").toBe("0");
  expect(page.url()).toBe(URLS.greenhouse);
  expect((await admin.from("applications").select("id").eq("user_id", userId).eq("job_id", jobs.greenhouse.id)).data).toEqual([]);

  // The user checks the page, picks the dropdowns, ticks consent and clicks Submit; the confirmation page appears;
  // the tracker updates.
  await page.locator("#country").fill("India");
  await page.locator('input[name="question_109[]"]').check();
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page).toHaveURL(/\/confirmation$/);
  await expect
    .poll(async () => (await admin.from("applications").select("status, via, resume_version_id").eq("user_id", userId).eq("job_id", jobs.greenhouse.id).maybeSingle()).data, { timeout: 20_000 })
    .toMatchObject({ status: "applied", via: "extension", resume_version_id: jobs.greenhouse.versionId });
  await expect(panel.getByText("Application logged in your tracker.")).toBeVisible();
  await panel.close();
  await page.close();
});

test("Lever: label-wrapped form, user's standard answers in custom questions and a dropdown", async () => {
  const page = await context.newPage();
  await page.goto(URLS.lever);
  await expect(page.locator("html")).toHaveAttribute("data-raasta", "ready");
  const panel = await openPanel(URLS.lever);
  await expect(panel.getByRole("heading", { name: "Backend Developer" })).toBeVisible({ timeout: 30_000 });
  await panel.getByRole("button", { name: "Fill the form" }).click();
  await expect(panel.getByText(/attached your resume/)).toBeVisible({ timeout: 30_000 });

  const v = (sel: string) => page.locator(sel).inputValue();
  expect(await v('input[name="name"]')).toBe("Asha Verma");
  expect(await v('input[name="email"]')).toBe("asha.verma@example.com");
  expect(await v('input[name="phone"]')).toBe("+91 98765 43210");
  expect(await v('input[name="location"]')).toBe("Pune, Maharashtra");
  expect(await v('input[name="org"]')).toBe("Synthetic Labs");
  expect(await v('input[name="urls[LinkedIn]"]')).toBe("https://www.linkedin.com/in/asha-verma-example");
  expect(await v('input[name="urls[GitHub]"]')).toBe("https://github.com/asha-example");
  expect(await v('input[name="cards[c1][field2]"]')).toBe("8–10 LPA");
  expect(await page.locator('select[name="cards[c1][field1]"] option:checked').textContent()).toBe("Yes");
  expect(await page.locator('input[name="resume"]').evaluate((el: HTMLInputElement) => el.files?.[0]?.type)).toBe("application/pdf");
  for (const sel of ['select[name="eeo[gender]"]', 'select[name="eeo[race]"]', 'select[name="eeo[veteran]"]']) expect(await v(sel)).toBe("");
  expect(await page.locator('input[name="consent[marketing]"]').isChecked()).toBe(false);
  const body = await page.locator("body").evaluate((b) => ({ ...b.dataset }));
  expect([body.submitEvents ?? "0", body.submitClicks ?? "0", body.untrusted ?? "0"]).toEqual(["0", "0", "0"]);
  expect(page.url()).toBe(URLS.lever);
  await panel.close();
  await page.close();
});

test("Ashby: single-page form; logs when the thank-you message replaces the form", async () => {
  const page = await context.newPage();
  await page.goto(URLS.ashby);
  await expect(page.locator("html")).toHaveAttribute("data-raasta", "ready");
  const panel = await openPanel(URLS.ashby);
  await expect(panel.getByRole("heading", { name: "Data Analyst" })).toBeVisible({ timeout: 30_000 });
  await panel.getByRole("button", { name: "Fill the form" }).click();
  await expect(panel.getByText(/attached your resume/)).toBeVisible({ timeout: 30_000 });

  const v = (sel: string) => page.locator(sel).inputValue();
  expect(await v("#_systemfield_name")).toBe("Asha Verma");
  expect(await v("#_systemfield_email")).toBe("asha.verma@example.com");
  expect(await v('input[type="tel"]')).toBe("+91 98765 43210");
  expect(await v(`[id="9a1f0c2e-1111-4a2b-9c3d-000000000002"]`)).toBe("https://www.linkedin.com/in/asha-verma-example");
  expect(await v(`[id="9a1f0c2e-1111-4a2b-9c3d-000000000006"]`)).toBe("June 2027");
  expect(await page.locator('input[value="no"]').isChecked()).toBe(true); // visa: from the user's own answer
  expect(await page.locator('input[name="eeo-gender"]:checked').count()).toBe(0);
  expect(await page.locator("#_systemfield_resume").evaluate((el: HTMLInputElement) => el.files?.[0]?.type)).toBe("application/pdf");
  const body = await page.locator("body").evaluate((b) => ({ ...b.dataset }));
  expect([body.submitEvents ?? "0", body.submitClicks ?? "0", body.untrusted ?? "0"]).toEqual(["0", "0", "0"]);

  await page.getByRole("button", { name: "Submit Application" }).click();
  await expect(page.getByText("Thanks for applying!")).toBeVisible();
  await expect
    .poll(async () => (await admin.from("applications").select("status, via, resume_version_id").eq("user_id", userId).eq("job_id", jobs.ashby.id).maybeSingle()).data, { timeout: 20_000 })
    .toMatchObject({ status: "applied", via: "extension", resume_version_id: jobs.ashby.versionId });
  await panel.close();
  await page.close();
});

test("does nothing on LinkedIn, even when the page has the same form", async () => {
  const page = await context.newPage();
  await page.goto(URLS.linkedin);
  await expect(page.locator("#first_name")).toBeVisible();
  await page.waitForTimeout(1000);
  expect(await page.locator("html").getAttribute("data-raasta")).toBeNull();
  expect(await page.locator("[data-raasta-field]").count()).toBe(0);
  const panel = await openPanel(URLS.linkedin);
  await expect(panel.getByRole("heading", { name: "Nothing to fill here" })).toBeVisible({ timeout: 15_000 });
  expect(await page.locator("#first_name").inputValue()).toBe("");
  await panel.close();
  await page.close();

  const { data: tokens } = await admin.from("extension_tokens").select("last_used_at").eq("user_id", userId);
  expect(tokens?.[0]?.last_used_at).toBeTruthy();
});
