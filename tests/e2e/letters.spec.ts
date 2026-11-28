import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

/** Phase 8: cover letter + outreach in the Application Kit (saved drafts; no AI). */
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
let userId = "";

test.afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("cover letter: flagged line blocks download until approved; edits enforce limits; outreach note counter", async ({ page }) => {
  const email = `raasta-e2e-letters-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Letter Tester" } });
  if (error) throw error;
  userId = u.user.id;
  await admin.from("vault_basics").upsert({ user_id: userId, full_name: "Letter Tester", email: "letter.tester@example.com", location: "Pune" });
  const { data: job } = await admin.from("jobs").select("id, title, company").eq("is_active", true).is("added_by", null).limit(1).single();
  const { data: cl } = await admin
    .from("generated_docs")
    .insert({
      user_id: userId,
      job_id: job!.id,
      type: "cover_letter",
      content: {
        version: 1,
        tone: "warm",
        resumeVersionId: null,
        name: "Letter Tester",
        greeting: "Dear Hiring Team,",
        paragraphs: ["I'd like to apply for this role.", "I improved page load time by 64% on a college project.", "I'd welcome a chat."],
        sign_off: "Best regards,",
        issues: [{ part: "Paragraph 2", reasons: ["“64%” isn't in your vault"] }],
        approved: false,
        edited: false,
      },
    })
    .select("id")
    .single();
  await admin.from("generated_docs").insert([
    { user_id: userId, job_id: job!.id, type: "cold_email", content: { version: 1, tone: "warm", subject: "Backend role: quick hello", body: "Hi,\n\nI'm applying for the role.\n\nThanks,", issues: [], approved: false } },
    { user_id: userId, job_id: job!.id, type: "linkedin_note", content: { version: 1, tone: "warm", note: "Hi, I'm applying for the role and would love to connect.", limit: 200, issues: [], approved: false } },
  ]);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(`/jobs/${job!.id}/apply`);

  await expect(page.getByRole("heading", { name: "Cover letter" })).toBeVisible();
  await expect(page.getByText("Check these before you send it")).toBeVisible();
  await expect(page.getByText(/isn't in your vault/)).toBeVisible();
  await expect(page.locator('a[href^="/api/render/letter/"]')).toHaveCount(0);
  expect((await page.request.get(`/api/render/letter/${cl!.id}/pdf`)).status()).toBe(409);
  if (shots) await page.screenshot({ path: `${shots}/kit-letter.png`, fullPage: true });

  // Approve: downloads open up.
  await page.getByRole("button", { name: "It's true, approve" }).first().click();
  await expect(page.getByText("You confirmed these details.").first()).toBeVisible();
  await expect(page.locator('a[href^="/api/render/letter/"]')).toHaveCount(2);
  const pdf = await page.request.get(`/api/render/letter/${cl!.id}/pdf`);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  expect((await page.request.get(`/api/render/letter/${cl!.id}/docx`)).status()).toBe(200);

  // Over the limit: can't save.
  const body = page.getByLabel("Cover letter", { exact: true });
  await body.fill(`${Array(260).fill("word").join(" ")}.`);
  await expect(page.getByText("260 / 250 words")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await body.fill("I'd like to apply for this role.\n\nI built a Java project.\n\nThanks for reading.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await expect.poll(async () => ((await admin.from("generated_docs").select("content").eq("id", cl!.id).single()).data?.content as { paragraphs: string[] }).paragraphs).toEqual(["I'd like to apply for this role.", "I built a Java project.", "Thanks for reading."]);

  // Outreach: note counter against its limit.
  await expect(page.getByRole("heading", { name: "Reach out (optional)" })).toBeVisible();
  await page.getByLabel("LinkedIn note").fill("x".repeat(205));
  await expect(page.getByText("205 / 200 characters")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save changes" })).toBeDisabled();
  await page.getByLabel("LinkedIn note").fill("Hi, applying for the role. Would love to connect.");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Saved.").first()).toBeVisible();
});
