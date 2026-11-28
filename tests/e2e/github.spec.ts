import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

/** Phase 11: a GitHub draft in the vault is marked as a draft until the user confirms it (no network, no AI). */
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
let userId = "";

test.afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("GitHub draft: shown as a draft, confirmed with one click + save", async ({ page }) => {
  const email = `raasta-e2e-github-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Git Tester" } });
  if (error) throw error;
  userId = u.user.id;
  await admin.from("profiles").update({ onboarding_step: "done" }).eq("id", userId);
  await admin.from("vault_basics").upsert({ user_id: userId, full_name: "Git Tester", email: "git.tester@example.com" });
  const { data: project } = await admin.from("projects").insert({ user_id: userId, name: "library-app", repo_url: "https://github.com/synthetic-dev/library-app", tech: ["Java"], source: "github", verified: false, sort: 0 }).select("id").single();
  await admin.from("bullets").insert({ user_id: userId, owner_type: "project", owner_id: project!.id, text: "Built a library app in Java.", source: "github", verified: false, sort: 0 });
  await admin.from("github_imports").insert({ user_id: userId, username: "synthetic-dev", repos: [] });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/vault");

  await page.getByText("Import projects from GitHub").click();
  await expect(page.getByLabel("GitHub username")).toHaveValue("synthetic-dev");
  const note = page.getByRole("note").filter({ hasText: "Draft from GitHub." });
  await expect(note).toContainText("It isn't used in resumes until you do.");
  if (shots) await page.screenshot({ path: `${shots}/vault-github.png`, fullPage: true });

  await note.getByRole("button", { name: "Looks right, use it" }).click();
  await expect(page.getByRole("note").filter({ hasText: "Draft from GitHub." })).toHaveCount(0);
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("All changes saved.")).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await admin.from("projects").select("verified").eq("user_id", userId).single()).data?.verified).toBe(true);
  await expect.poll(async () => (await admin.from("bullets").select("verified").eq("user_id", userId).single()).data?.verified).toBe(true);
});
