import { randomBytes } from "node:crypto";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { masterResume } from "@/lib/resume/master";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
const users: string[] = [];

async function newUser(page: Page, label: string) {
  const email = `raasta-e2e-${label}-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Tailor Tester" } });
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
    for (const bucket of ["uploads", "resumes"]) {
      const files = await admin.storage.from(bucket).list(id);
      if (files.data?.length) await admin.storage.from(bucket).remove(files.data.map((f) => `${id}/${f.name}`));
    }
    await admin.auth.admin.deleteUser(id);
  }
});

test("unverified points block download until approved; other users can't see the resume", async ({ page, browser }) => {
  const userId = await newUser(page, "block");
  const d = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "midlevel")!.truth);
  let n = 0;
  for (const x of [...d.experiences, ...d.projects]) {
    x.id = crypto.randomUUID();
    for (const b of x.bullets) b.id = `src-${++n}`;
  }
  const doc = masterResume(d);
  doc.experience[0].bullets[1] = { id: "b-risky", text: "Moved 40 services to Kubernetes on AWS.", source_bullet_ids: [d.experiences[0].bullets[1].id!] };
  const provenance: Record<string, { source_ids: string[]; status: string; reasons: string[] }> = {};
  for (const b of doc.experience.flatMap((e) => e.bullets)) provenance[b.id] = { source_ids: b.source_bullet_ids, status: "ok", reasons: [] };
  provenance["b-risky"] = { source_ids: [d.experiences[0].bullets[1].id!], status: "unverified", reasons: ["Number not in your vault: 40"] };
  const { data: v } = await admin
    .from("resume_versions")
    .insert({ user_id: userId, kind: "tailored", title: "Test version", template: "classic", doc, provenance, status: "ready", ats_score: 70, score_before: 55, page_count: 1, job_snapshot: { title: "Backend Engineer", company: "Synthetic", country: "IN", req: null } })
    .select("id")
    .single();
  const id = v!.id;

  await page.goto(`/tailor/${id}`);
  await expect(page.getByText("One point needs a look before you can download.")).toBeVisible();
  await expect(page.getByText("Number not in your vault: 40")).toBeVisible();
  expect((await page.request.get(`/api/render/${id}/pdf`)).status()).toBe(409);
  expect((await page.request.get(`/api/render/${id}/docx`)).status()).toBe(409);
  expect((await page.request.get(`/api/render/${id}/pdf?inline=1`)).status()).toBe(200); // preview always works
  if (shots) await page.screenshot({ path: `${shots}/tailor-blocked.png`, fullPage: true });

  await page.getByRole("button", { name: "It's true, approve" }).click();
  await expect(page.getByText("Approved by you")).toBeVisible();
  const pdf = await page.request.get(`/api/render/${id}/pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await page.request.get(`/api/render/${id}/docx`)).status()).toBe(200);

  // Someone else: not found (RLS).
  const other = await browser.newPage();
  await newUser(other, "other");
  expect((await other.request.get(`/api/render/${id}/pdf?inline=1`)).status()).toBe(404);
  await other.goto(`/tailor/${id}`);
  await expect(other.getByText("This page could not be found.")).toBeVisible();
  await other.close();
});

// Real end to end: upload → vault → job → tailor (Inngest + Claude, ~5¢) → editor → download.
test("tailor a resume for a real job, end to end", async ({ page }) => {
  test.skip(process.env.E2E_INNGEST !== "1" || process.env.RUN_LIVE_AI !== "1", "needs E2E_INNGEST=1 and RUN_LIVE_AI=1");
  test.setTimeout(300_000);
  const userId = await newUser(page, "tailor");
  await admin.from("profiles").update({ role: "admin" }).eq("id", userId);

  await page.goto("/onboarding");
  await page.getByLabel("Resume file").setInputFiles(path.resolve("tests/fixtures/resumes/intern.pdf"));
  await expect(page).toHaveURL(/\/onboarding\/review\//, { timeout: 150_000 });
  await page.getByRole("button", { name: "Save to my vault" }).click();
  await expect(page).toHaveURL(/\/onboarding\/missing$/);

  const { data: job } = await admin.from("jobs").select("id, title").eq("is_active", true).eq("country", "IN").ilike("title", "%backend%").not("description", "is", null).limit(1).single();
  await page.goto(`/jobs/${job!.id}`);
  await page.getByRole("link", { name: "Tailor my resume" }).click();
  await expect(page.getByRole("heading", { name: "Tailor your resume" })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/tailor-setup.png`, fullPage: true });
  await page.getByRole("button", { name: "Make my resume" }).click();
  await expect(page.getByText("Making your resume")).toBeVisible();
  await expect(page).toHaveURL(/\/tailor\/[0-9a-f-]{36}$/, { timeout: 240_000 });

  await expect(page.getByText("ATS score for this job")).toBeVisible();
  await expect(page.getByText("1 page", { exact: true })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/tailor-editor.png`, fullPage: true });

  const versionId = page.url().split("/").pop()!;
  const { data: v } = await admin.from("resume_versions").select("status, page_count, ats_score, score_before, provenance").eq("id", versionId).single();
  expect(v).toMatchObject({ status: "ready", page_count: 1 });
  const unverified = Object.values(v!.provenance as Record<string, { status: string }>).filter((p) => p.status === "unverified").length;
  const res = await page.request.get(`/api/render/${versionId}/pdf`);
  expect(res.status()).toBe(unverified ? 409 : 200);
  console.info(`tailored: ATS ${v!.score_before} → ${v!.ats_score}, unverified ${unverified}`);
});
