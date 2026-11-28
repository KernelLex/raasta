import { randomBytes } from "node:crypto";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const shots = process.env.E2E_SCREENSHOT_DIR;
const users: string[] = [];

async function signInAsNewUser(page: Page, label: string) {
  const email = `raasta-e2e-${label}-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Test User" } });
  if (error) throw error;
  users.push(data.user.id);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return data.user.id;
}

test.afterAll(async () => {
  for (const id of users) {
    const files = await admin.storage.from("uploads").list(id);
    if (files.data?.length) await admin.storage.from("uploads").remove(files.data.map((f) => `${id}/${f.name}`));
    await admin.auth.admin.deleteUser(id);
  }
});

test("manual vault editing persists across reloads", async ({ page }) => {
  await signInAsNewUser(page, "vault");
  await page.goto("/vault");

  await page.getByLabel("Full name").fill("Kavya Menon");
  await page.getByLabel("Email").fill("kavya@example.com");
  await page.getByRole("button", { name: "Add experience" }).click();
  await page.getByLabel("Title").fill("Product Intern");
  await page.getByLabel("Company").fill("Lumen Labs");
  await page.getByLabel("Started").first().fill("June 2024");
  await page.getByRole("button", { name: "Add a point" }).first().click();
  await page.getByLabel("Point 1").fill("Ran 12 user interviews for the onboarding redesign.");
  await page.getByLabel("Your skills").fill("figma, js");
  await page.getByLabel("Your skills").press("Enter");

  // Bad date is caught before saving.
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Use YYYY-MM or YYYY")).toBeVisible();
  await page.getByLabel("Started").first().fill("2024-06");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible({ timeout: 20_000 });

  await page.reload();
  await expect(page.getByLabel("Full name")).toHaveValue("Kavya Menon");
  await expect(page.getByLabel("Company")).toHaveValue("Lumen Labs");
  await expect(page.getByLabel("Point 1")).toHaveValue("Ran 12 user interviews for the onboarding redesign.");
  await expect(page.getByText("JavaScript", { exact: true })).toBeVisible(); // "js" was canonicalised
  await expect(page.getByText(/Your vault is \d+% complete/)).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/vault.png`, fullPage: true });

  // Remove the role, save, reload: it's gone.
  await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible({ timeout: 20_000 });
  await page.reload();
  await expect(page.getByLabel("Company")).toHaveCount(0);
});

// Upload → Inngest → real Claude parse → review → save. Needs `pnpm inngest:dev` and costs ~1-2 cents.
test("onboarding end to end: upload → review → checklist → preferences → dashboard score", async ({ page }) => {
  test.skip(process.env.E2E_INNGEST !== "1" || process.env.RUN_LIVE_AI !== "1", "needs E2E_INNGEST=1 and RUN_LIVE_AI=1");
  test.setTimeout(180_000);
  const userId = await signInAsNewUser(page, "upload");
  await admin.from("profiles").update({ role: "admin" }).eq("id", userId); // skip free-user task limits in tests

  await page.goto("/onboarding");
  if (shots) await page.screenshot({ path: `${shots}/onboarding.png` });
  await page.getByLabel("Resume file").setInputFiles(path.resolve("tests/fixtures/resumes/intern.pdf"));
  await expect(page.getByText("Reading your resume")).toBeVisible({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/onboarding\/review\//, { timeout: 150_000 });

  await expect(page.getByLabel("Full name")).toHaveValue("Rohan Mehta");
  await expect(page.getByLabel("Company")).toHaveValue("Bluefin Analytics");
  if (shots) await page.screenshot({ path: `${shots}/review.png`, fullPage: true });

  await page.getByRole("button", { name: "Save to my vault" }).click();
  await expect(page).toHaveURL(/\/onboarding\/missing$/);
  await expect(page.getByText("Add a phone number recruiters can reach.")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/missing.png`, fullPage: true });

  // Phase 2: preferences, then the dashboard shows a resume score.
  await page.getByRole("link", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/onboarding\/preferences$/);
  await page.getByRole("button", { name: "+ Software Engineer" }).click();
  await page.getByRole("button", { name: "Entry level / fresher" }).click();
  await page.getByLabel("Minimum pay you'd accept (LPA)").fill("6");
  if (shots) await page.screenshot({ path: `${shots}/preferences.png`, fullPage: true });
  await page.getByRole("button", { name: "Save and finish" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Resume score")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/dashboard-p2.png`, fullPage: true });

  await page.getByRole("link", { name: "See all fixes" }).click();
  await expect(page.getByRole("heading", { name: "Resume score" })).toBeVisible();
  await expect(page.getByText("Fit for your target role")).toBeVisible();
  await expect(page.getByText("Our estimate. Real hiring systems vary.")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/score.png`, fullPage: true });

  const prefs = await admin.from("preferences").select("target_titles, salary_min, countries").eq("user_id", userId).single();
  expect(prefs.data).toMatchObject({ target_titles: ["Software Engineer"], salary_min: 600000, countries: ["IN"] });
  await page.goto("/vault");
  await expect(page.getByLabel("Company")).toHaveValue("Bluefin Analytics");
});
