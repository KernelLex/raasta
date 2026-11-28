import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { companyKey as keyOf } from "@/lib/jobs/text";

/** Phase 10: company brief with citations, prep with STAR stories from the vault, practice history (saved; no AI). */
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
let userId = "";
let companyKey = "";

test.afterAll(async () => {
  if (companyKey) await admin.from("company_intel").delete().eq("company_key", companyKey);
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("interview prep: cited brief, stories from the vault, practise link, earlier feedback", async ({ page }) => {
  const email = `raasta-e2e-prep-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Prep Tester" } });
  if (error) throw error;
  userId = u.user.id;
  const company = `Synthetic Prep Co ${randomBytes(3).toString("hex")}`;
  companyKey = keyOf(company);
  const { data: job } = await admin.from("jobs").insert({ source: "user", source_job_id: "prep", dedupe_key: `user:${userId}:prep`, added_by: userId, title: "Backend Developer", company, is_active: true, sources: ["user"], country: "IN" }).select("id").single();
  await admin.from("company_intel").upsert({
    company_key: companyKey,
    brief: { company, facts: [{ section: "overview", text: "Builds payment tools for small shops.", date: "", urls: ["https://synthetic-prep.example/about"] }, { section: "interview", text: "Two technical rounds and a culture chat.", date: "2026", urls: ["https://reviews.example/prep"] }] },
    citations: [{ url: "https://synthetic-prep.example/about", title: "About us" }, { url: "https://reviews.example/prep", title: "Interview reviews" }],
    fetched_at: new Date().toISOString(),
  });
  const bulletId = crypto.randomUUID();
  await admin.from("generated_docs").insert([
    {
      user_id: userId,
      job_id: job!.id,
      type: "interview_prep",
      content: {
        version: 1,
        intelKey: companyKey,
        prep: {
          rounds: [{ name: "Technical screen", what: "Java and APIs" }],
          questions: [
            { category: "technical", question: "How do you design a REST API?", why: "REST APIs", citations: [] },
            { category: "company", question: "How would you prepare for two technical rounds?", why: "Their process", citations: ["https://reviews.example/prep"] },
          ],
          topics: [{ topic: "Spring Boot", requirement: "Backend services" }],
          stories: [{ title: "Library app", fits: "A project you're proud of", situation: "Our college library used paper records.", task: "Build a simple system.", action: "I built a Java app.", result: "Staff used it every day.", source_ids: [bulletId], sources: [{ id: bulletId, text: "Built a Java library management app used by college staff" }], issues: [] }],
        },
      },
    },
    {
      user_id: userId,
      job_id: job!.id,
      type: "interview_practice",
      content: { version: 1, question: "How do you design a REST API?", answer: "I start with resources.", feedback: { scores: { structure: 3, specificity: 2, relevance: 4 }, went_well: ["Clear start"], improve: ["Give an example"], better: "I start with the resources, like books and members in my library app.", source_ids: [bulletId], issues: [] } },
    },
  ]);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto(`/jobs/${job!.id}`);
  await page.getByRole("link", { name: "Interview prep" }).click();
  await expect(page.getByRole("heading", { name: "Interview prep" })).toBeVisible();

  // Every brief fact links to its source.
  await expect(page.getByText("Builds payment tools for small shops.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Source 1: synthetic-prep.example" })).toHaveAttribute("href", "https://synthetic-prep.example/about");
  await expect(page.getByRole("link", { name: "Source 2: reviews.example" })).toHaveAttribute("href", "https://reviews.example/prep");

  // The STAR story shows the vault bullet it came from.
  const story = page.getByLabel("Story: Library app");
  await expect(story.getByText("From your vault:")).toBeVisible();
  await expect(story.locator(`[data-source-id="${bulletId}"]`)).toContainText("Built a Java library management app");

  // Practise a question: it's prefilled; feedback needs an answer first.
  await page.getByRole("link", { name: "Practise" }).first().click();
  await expect(page.getByLabel("Question")).toHaveValue("How do you design a REST API?");
  await expect(page.getByRole("button", { name: "Get feedback" })).toBeDisabled();
  await page.getByText("Earlier practice (1)").click();
  await expect(page.getByLabel("Feedback")).toContainText("library app");
  await expect(page.getByLabel("Structure: 3 out of 5")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/prep.png`, fullPage: true });

  await page.goto("/interview");
  await expect(page.getByRole("link", { name: "Open prep" })).toHaveAttribute("href", `/jobs/${job!.id}/prep`);
});
