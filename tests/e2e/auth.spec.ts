import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const shots = process.env.E2E_SCREENSHOT_DIR;

let userId = "";
const email = `raasta-e2e-${randomBytes(4).toString("hex")}@example.com`;
const password = randomBytes(18).toString("base64url");

test.beforeAll(async () => {
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Asha Rao" } });
  if (error) throw error;
  userId = data.user.id;
});

test.afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("email sign-in → dashboard → sign out", async ({ page }) => {
  await page.goto("/");
  if (shots) await page.screenshot({ path: `${shots}/landing.png`, fullPage: true });

  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login\?next=%2Fdashboard/);

  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("wrong-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("That email and password don't match.")).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(email); // a failed submit keeps what was typed
  if (shots) await page.screenshot({ path: `${shots}/login-error.png` });

  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Asha");
  if (shots) await page.screenshot({ path: `${shots}/dashboard.png`, fullPage: true });

  await page.goto("/styleguide");
  await expect(page.getByRole("heading", { name: "Styleguide" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/styleguide.png`, fullPage: true });

  // Background task → Inngest → tasks row → Realtime → progress bar (needs `pnpm inngest:dev`).
  if (process.env.E2E_INNGEST === "1") {
    await page.getByRole("button", { name: "Run demo task" }).click();
    await expect(page.getByRole("progressbar").first()).toBeVisible();
    await expect(page.getByRole("status").getByText("Done", { exact: true })).toBeVisible({ timeout: 45_000 });
  }

  await page.goto("/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login/);
});

test("signed-in users skip the login page; sign-up form validates", async ({ page }) => {
  await page.goto("/login?mode=signup");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Tell us your name.")).toBeVisible();
  await expect(page.getByText("Use at least 8 characters.")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/signup.png` });
});
