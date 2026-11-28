import { randomBytes } from "node:crypto";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

/**
 * Phase 12 acceptance (BUILD.md §17): the whole journey in one go, with real AI and Inngest:
 * sign up → confirm email → upload → resume score → job feed → tailor → apply → tracker. About 15¢.
 * The confirmation email isn't sent (Supabase's built-in mailer only reaches team members): the test asks Supabase
 * for the real confirmation link and follows it, exactly as a user clicking it would.
 */
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
let userId = "";

test.afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("signup → upload → score → feed → tailor → apply → tracker", async ({ page, context }) => {
  test.skip(process.env.E2E_INNGEST !== "1" || process.env.RUN_LIVE_AI !== "1", "needs E2E_INNGEST=1 and RUN_LIVE_AI=1");
  test.setTimeout(600_000);
  const email = `raasta-e2e-journey-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");

  // 1. Sign up.
  await page.goto("/");
  await page.getByRole("link", { name: "Get started" }).click();
  await expect(page.getByRole("button", { name: "Create account" })).toBeVisible();
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "signup", email, password, options: { data: { full_name: "Journey Tester" } } });
  if (error) throw error;
  userId = link.user.id;
  await page.goto(`/callback?token_hash=${link.properties.hashed_token}&type=signup&next=/onboarding`);
  await expect(page).toHaveURL(/\/onboarding$/);
  await admin.from("profiles").update({ role: "admin" }).eq("id", userId); // no free-user limits in tests (budget still applies)

  // 2. Upload → review → vault.
  await page.getByLabel("Resume file").setInputFiles(path.resolve("tests/fixtures/resumes/intern.pdf"));
  await expect(page).toHaveURL(/\/onboarding\/review\//, { timeout: 150_000 });
  await page.getByRole("button", { name: "Save to my vault" }).click();
  await expect(page).toHaveURL(/\/onboarding\/missing$/);

  // 3. Preferences → dashboard with a resume score.
  await page.getByRole("link", { name: "Continue" }).click();
  await page.getByRole("button", { name: "+ Software Engineer" }).click();
  await page.getByRole("button", { name: "Entry level / fresher" }).click();
  await page.getByRole("button", { name: "Save and finish" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Resume score")).toBeVisible();

  // 4. Feed: matches are computed in the background after preferences are saved.
  await expect
    .poll(async () => (await admin.from("job_matches").select("job_id", { count: "exact", head: true }).eq("user_id", userId)).count ?? 0, { timeout: 120_000, intervals: [3000] })
    .toBeGreaterThan(10);
  await page.goto("/jobs");
  const first = page.locator(`main a[href^="/jobs/"]:not([href="/jobs/new"])`).first();
  await expect(first).toBeVisible();
  await first.click();
  await expect(page.getByText("The parts below add up to the score.")).toBeVisible();
  const jobId = page.url().split("/").pop()!;

  // 5. Tailor.
  await page.getByRole("link", { name: "Tailor my resume" }).click();
  await page.getByRole("button", { name: "Make my resume" }).click();
  await expect(page).toHaveURL(/\/tailor\/[0-9a-f-]{36}$/, { timeout: 300_000 });
  await expect(page.getByText("ATS score for this job")).toBeVisible();
  const versionId = page.url().split("/").pop()!;

  // 6. Apply: kit → open the real page → "Yes, I applied".
  await page.goto(`/jobs/${jobId}/apply`);
  await expect(page.getByRole("heading", { name: "Your application kit" })).toBeVisible();
  const popup = context.waitForEvent("page");
  await page.getByRole("link", { name: "Open the application page" }).click();
  await (await popup).close();
  await page.getByRole("button", { name: "Yes, I applied" }).click();
  await expect(page.getByText("Logged as applied.")).toBeVisible();

  // 7. Tracker: under Applied, linked to the exact resume version.
  await page.goto("/applications");
  const applied = page.getByRole("region", { name: "Applied" });
  await expect(applied.getByRole("link", { name: /Resume/ })).toHaveAttribute("href", `/tailor/${versionId}`);
  const { data: app } = await admin.from("applications").select("status, resume_version_id").eq("user_id", userId).eq("job_id", jobId).single();
  expect(app).toEqual({ status: "applied", resume_version_id: versionId });
  if (shots) await page.screenshot({ path: `${shots}/journey-tracker.png`, fullPage: true });
});
