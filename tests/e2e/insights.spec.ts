import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

/** Phase 7: the insights page shows real skill demand, a learning plan and Career Fit v2 (saved results; no AI). */
const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
let userId = "";

test.afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("insights: demand you have vs gaps, learning plan links, roles tied to real jobs", async ({ page }) => {
  const email = `raasta-e2e-insights-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Insight Tester" } });
  if (error) throw error;
  userId = u.user.id;
  await admin.from("profiles").update({ onboarding_step: "done" }).eq("id", userId);
  await admin.from("preferences").upsert({ user_id: userId, target_titles: ["Software Engineer"], countries: ["IN"], cities: [], remote_pref: ["onsite", "hybrid", "remote"], seniority: "entry", years_experience: 0, employment_types: ["full_time"] });

  // The top skill for software jobs in India: mark it as one the user has.
  const { data: top } = await admin.from("skill_demand").select("skill, share, total").eq("family", "software").eq("country", "IN").eq("city", "").order("share", { ascending: false }).limit(2);
  expect(top?.length).toBe(2);
  await admin.from("user_skills").insert({ user_id: userId, raw_name: top![0].skill, source: "manual" });

  const { data: job } = await admin.from("jobs").select("id, title, company").eq("is_active", true).is("added_by", null).limit(1).single();
  // Phase 9: a saved salary check (every figure with its source).
  await admin.from("generated_docs").insert({
    user_id: userId,
    type: "salary_check",
    content: {
      version: 1,
      ask: 1_000_000,
      cached: false,
      result: {
        version: 1,
        role: "Software Engineer",
        country: "IN",
        city: "Bengaluru",
        seniority: "entry",
        currency: "INR",
        stats: { p25: 600_000, median: 780_000, p75: 950_000, n: 12, currency: "INR", byKind: { posted: 4, web: 8 } },
        confidence: "medium",
        sources: [
          { kind: "posted", label: `${job!.title} · ${job!.company}`, jobId: job!.id, count: 4, range: "₹6–9 LPA" },
          { kind: "web", label: "Synthetic salary survey 2026", url: "https://salary.example.org/survey", count: 8, range: "₹6.5–10 LPA" },
        ],
        explanation: "Most entry-level Software Engineer offers in Bengaluru sit between ₹6 LPA and ₹9.5 LPA.",
      },
    },
  });
  await admin.from("generated_docs").insert([
    {
      user_id: userId,
      type: "learning_roadmap",
      content: {
        version: 1,
        role: "Software Engineer",
        country: "IN",
        gaps: [{ skill: top![1].skill, share: Number(top![1].share), jobs: 10 }],
        roadmap: { items: [{ skill: top![1].skill, why: "Most backend roles use it.", time_estimate: "2–3 weeks", resources: [{ title: "Official getting started guide", url: "https://docs.example.org/start", kind: "docs" }] }] },
        sources: [],
      },
    },
    {
      user_id: userId,
      type: "career_fit",
      content: {
        version: 2,
        country: "IN",
        matches: 42,
        demand: [],
        fit: {
          next_step: "Apply to the two best matches this week.",
          roles: [{ title: "Software Engineer", seniority: "entry", likelihood: "medium", why: "Your projects use the main tools.", gaps: [top![1].skill], matching_jobs: 42, sample_jobs: [{ ...job, score: 77 }], typical_pay: { text: "₹6–9 LPA", source_url: "", source_label: "from 5 salaries posted on these jobs" } }],
        },
      },
    },
  ]);

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/insights");

  const demand = page.getByLabel("Skills for software engineering jobs");
  await expect(page.getByRole("heading", { name: "Software engineering jobs in India" })).toBeVisible();
  const first = demand.getByRole("listitem").filter({ hasText: top![0].skill }).first();
  await expect(first).toContainText(`${Math.round(Number(top![0].share) * 100)}%`);
  await expect(first).toContainText("You have it");
  await expect(demand.getByRole("listitem").filter({ hasText: top![1].skill }).first()).toContainText("To learn");
  await expect(page.getByText(`Share of ${top![0].total} jobs posted in the last 30 days`)).toBeVisible();

  await expect(page.getByRole("link", { name: /Official getting started guide/ })).toHaveAttribute("href", "https://docs.example.org/start");
  await expect(page.getByText("42 jobs in your feed fit this role")).toBeVisible();
  await expect(page.getByRole("link", { name: `${job!.title} · ${job!.company}` })).toHaveAttribute("href", `/jobs/${job!.id}`);
  await expect(page.getByText("(from 5 salaries posted on these jobs)")).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh my plan" })).toBeVisible();

  const salary = page.getByLabel("Salary result");
  await expect(salary.getByText("₹6–9.5 LPA", { exact: true })).toBeVisible();
  await expect(salary.getByText("Median ₹7.8 LPA")).toBeVisible();
  await expect(salary.getByText("Medium confidence")).toBeVisible();
  await expect(salary).toContainText("Your ask of ₹10 LPA is above the typical range.");
  await expect(salary).toContainText("Based on 12 salaries: 4 posted on job listings, 8 web-sourced.");
  await salary.getByText("Sources (2)").click();
  await expect(salary.getByRole("link", { name: /Synthetic salary survey 2026/ })).toHaveAttribute("href", "https://salary.example.org/survey");
  await expect(salary.getByRole("link", { name: `${job!.title} · ${job!.company}` })).toHaveAttribute("href", `/jobs/${job!.id}`);
  await expect(page.getByLabel(/Your expected pay \(LPA/)).toHaveValue("10");
  await expect(page.getByLabel("Where")).toHaveValue("Bengaluru");
  if (shots) await page.screenshot({ path: `${shots}/insights.png`, fullPage: true });
});
