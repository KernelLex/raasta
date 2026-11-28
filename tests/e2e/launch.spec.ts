import { randomBytes } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { strFromU8, unzipSync } from "fflate";

/** Phase 12: admin dashboard (admins only), digest opt-in, export, delete account. No AI. */
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
const created: string[] = [];

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id).catch(() => {});
});

async function newUser(page: Page, label: string, role: "user" | "admin" = "user") {
  const email = `raasta-e2e-${label}-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: `${label} Tester` } });
  if (error) throw error;
  created.push(u.user.id);
  await admin.from("profiles").update({ onboarding_step: "done" }).eq("id", u.user.id);
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  // Roles follow ADMIN_EMAILS at sign-in (admin-sync), so a test admin is promoted afterwards.
  if (role === "admin") {
    await admin.from("profiles").update({ role }).eq("id", u.user.id);
    await page.reload();
  }
  return { id: u.user.id, email };
}

test("admin dashboard: admins only; budget, cost chart, flags", async ({ page, browser }) => {
  const other = await browser.newPage();
  await newUser(other, "notadmin");
  const r = await other.goto("/admin");
  expect(r?.status()).toBe(404); // non-admins get a plain 404: the page doesn't advertise itself
  await expect(other.getByRole("link", { name: "Admin" })).toHaveCount(0);
  await other.close();

  await newUser(page, "admin", "admin");
  await page.getByRole("link", { name: "Admin" }).click();
  await expect(page.getByRole("heading", { name: "Admin", level: 1 })).toBeVisible();
  await expect(page.getByText("AI spend this month")).toBeVisible();
  await expect(page.getByText("of $10.00")).toBeVisible();
  await expect(page.getByRole("img", { name: /AI cost per day for the last 14 days/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: /ATS boards \(\d+ active\)/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Crawl boards" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/admin.png`, fullPage: true });

  const before = (await admin.from("feature_flags").select("enabled").eq("key", "digest_emails").single()).data!.enabled;
  await page.locator("label", { hasText: "digest_emails" }).getByRole("checkbox").click();
  await expect.poll(async () => (await admin.from("feature_flags").select("enabled").eq("key", "digest_emails").single()).data!.enabled).toBe(!before);
  await admin.from("feature_flags").update({ enabled: before }).eq("key", "digest_emails");
});

test("settings: digest opt-in, export zip, delete account", async ({ page }) => {
  const u = await newUser(page, "data");
  await admin.from("vault_basics").upsert({ user_id: u.id, full_name: "Data Tester", email: "data.tester@example.com" });
  await page.goto("/settings");

  await page.getByRole("checkbox", { name: /Email me new jobs that match me/ }).check();
  await expect.poll(async () => (await admin.from("profiles").select("email_digest").eq("id", u.id).single()).data?.email_digest).toBe(true);

  const res = await page.request.get("/api/export");
  expect(res.status()).toBe(200);
  expect(res.headers()["content-type"]).toBe("application/zip");
  const data = JSON.parse(strFromU8(unzipSync(new Uint8Array(await res.body()))["raasta-export.json"]));
  expect(data.vault.basics.full_name).toBe("Data Tester");
  if (shots) await page.screenshot({ path: `${shots}/settings-data.png`, fullPage: true });

  await page.getByText("Delete my account", { exact: true }).first().click();
  const del = page.getByRole("button", { name: "Delete my account" });
  await expect(del).toBeDisabled();
  await page.getByLabel(`Type ${u.email} to confirm`).fill(u.email);
  await del.click();
  await expect(page).toHaveURL(/\/\?deleted=1$/);
  await expect(page.getByText("Your account and everything in it have been deleted.")).toBeVisible();
  expect((await admin.auth.admin.getUserById(u.id)).data.user).toBeNull();
});
