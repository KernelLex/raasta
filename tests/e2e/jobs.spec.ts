import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
let userId = "";

test.afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("job feed: ≥100 matches, filters, breakdown adds up, explanation, save and hide", async ({ page }) => {
  test.setTimeout(180_000);
  const email = `raasta-e2e-jobs-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Feed Tester" } });
  if (error) throw error;
  userId = data.user.id;
  await admin.from("preferences").upsert({
    user_id: userId,
    target_titles: ["Software Engineer", "Full Stack Developer"],
    countries: ["IN"],
    cities: ["Bengaluru"],
    remote_pref: ["onsite", "hybrid", "remote"],
    seniority: "mid",
    years_experience: 3,
    employment_types: ["full_time"],
  });
  await admin.from("user_skills").insert(
    ["React", "Node.js", "TypeScript", "PostgreSQL", "AWS", "Docker", "Python", "Java"].map((raw_name) => ({ user_id: userId, raw_name, source: "manual" as const })),
  );
  execFileSync("pnpm", ["match-user", userId], { stdio: "pipe", shell: true });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("Top matches")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/dashboard-p3.png`, fullPage: true });

  await page.goto("/jobs");
  const total = Number((await page.getByText(/^\d+ jobs?$/).textContent())?.split(" ")[0]);
  expect(total).toBeGreaterThanOrEqual(100);
  if (shots) await page.screenshot({ path: `${shots}/jobs.png`, fullPage: false });

  // Remote filter only shows remote jobs.
  await page.goto("/jobs?setup=remote");
  // The first meta line of each card is "company · place · when" (a second line may hold fit advice).
  const metas = await page.locator(`main a[href^="/jobs/"]:not([href="/jobs/new"])`).evaluateAll((cards) => cards.map((c) => c.querySelector("p.text-meta")?.textContent ?? ""));
  expect(metas.length).toBeGreaterThan(0);
  expect(metas.every((m) => m.includes("Remote"))).toBe(true);

  // Open the top match: the breakdown adds up to the score.
  await page.goto("/jobs");
  await page.locator(`main a[href^="/jobs/"]:not([href="/jobs/new"])`).first().click();
  await expect(page.getByText("The parts below add up to the score.")).toBeVisible();
  const score = Number(await page.locator("svg + span").first().textContent());
  const parts = await page.locator("li span.tabular-nums").allTextContents();
  const sum = parts.map((t) => Number(t.split("/")[0].trim())).reduce((a, b) => a + b, 0);
  expect(sum).toBe(score);

  if (process.env.RUN_LIVE_AI === "1") {
    await expect(page.getByText("Going for you").or(page.getByText("Worth knowing")).first()).toBeVisible({ timeout: 60_000 });
  }
  if (shots) await page.screenshot({ path: `${shots}/job.png`, fullPage: true });

  // Save it, find it under Saved, then hide it.
  const title = (await page.getByRole("heading", { level: 1 }).textContent())!;
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible({ timeout: 15_000 }); // first server action compiles on demand in dev
  await page.goto("/jobs?saved=1");
  await expect(page.getByText(title, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Hide" }).first().click();
  await page.goto("/jobs?saved=1");
  await expect(page.getByText("You haven't saved any jobs yet.")).toBeVisible();
});
