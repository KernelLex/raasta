import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { masterResume } from "@/lib/resume/master";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
const shots = process.env.E2E_SCREENSHOT_DIR;
let userId = "";
// Wide enough that every tracker column is on screen (no auto-scroll mid-drag).
test.use({ viewport: { width: 1920, height: 1000 } });

test.afterAll(async () => {
  if (userId) await admin.auth.admin.deleteUser(userId);
});

test("application kit → apply → tracker, linked to the exact resume version", async ({ page, context }) => {
  test.setTimeout(180_000);
  const email = `raasta-e2e-apply-${randomBytes(4).toString("hex")}@example.com`;
  const password = randomBytes(18).toString("base64url");
  const { data: u, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: "Apply Tester" } });
  if (error) throw error;
  userId = u.user.id;

  const { data: job } = await admin.from("jobs").select("id, title, company").eq("is_active", true).is("added_by", null).not("apply_url", "is", null).limit(1).single();
  const d = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
  for (const x of [...d.experiences, ...d.projects]) {
    x.id = crypto.randomUUID();
    for (const b of x.bullets) b.id = crypto.randomUUID();
  }
  const doc = masterResume(d);
  const provenance = Object.fromEntries([...doc.experience, ...doc.projects].flatMap((x) => x.bullets).map((b) => [b.id, { source_ids: b.source_bullet_ids, status: "ok", reasons: [] }]));
  const { data: version } = await admin
    .from("resume_versions")
    .insert({ user_id: userId, job_id: job!.id, kind: "tailored", title: `${job!.title} · ${job!.company}`, template: "classic", doc, provenance, status: "ready", ats_score: 72, score_before: 60, page_count: 1, job_snapshot: { title: job!.title, company: job!.company, country: "IN", req: null } })
    .select("id")
    .single();

  const consoleErrors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });

  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto(`/jobs/${job!.id}`);
  await page.getByRole("link", { name: "Prepare application" }).click();
  await expect(page.getByRole("heading", { name: "Your application kit" })).toBeVisible();
  await expect(page.getByText("ATS score 60 → 72")).toBeVisible();

  // Standard answers: typed by the user, then shown with copy buttons.
  await page.getByLabel("What is your notice period?").fill("Immediate joiner");
  await page.getByLabel("What are your salary expectations?").fill("8–10 LPA");
  await page.getByRole("button", { name: "Save answers" }).click();
  await expect(page.getByText("Immediate joiner")).toBeVisible();

  // Sensitive questions are refused; standard ones are pointed to your own answers. No AI involved.
  await page.getByLabel("Another question").fill("Please select your gender and ethnicity (voluntary self-identification)");
  await page.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(page.getByText("We never fill in diversity, disability, veteran or legal questions.")).toBeVisible();
  await page.getByLabel("Another question").fill("What is your expected CTC?");
  await page.getByRole("button", { name: "Answer", exact: true }).click();
  await expect(page.getByText("This one uses your standard answers above")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/apply-kit.png`, fullPage: true });

  // Open the real application page (new tab), then confirm.
  const popup = context.waitForEvent("page");
  await page.getByRole("link", { name: "Open the application page" }).click();
  await (await popup).close();
  await page.getByRole("button", { name: "Yes, I applied" }).click();
  await expect(page.getByText("Logged as applied.")).toBeVisible();

  const { data: app } = await admin.from("applications").select("id, status, resume_version_id, via").eq("user_id", userId).eq("job_id", job!.id).single();
  expect(app).toMatchObject({ status: "applied", resume_version_id: version!.id, via: "web" });

  // Tracker: the card is under Applied, links the resume; drag it to Interview.
  await page.goto("/applications");
  const applied = page.getByRole("region", { name: "Applied" });
  await expect(applied.getByText(job!.title)).toBeVisible();
  await expect(applied.getByRole("link", { name: /Resume · 72/ })).toHaveAttribute("href", `/tailor/${version!.id}`);
  await expect(page.getByText("Applied this week")).toBeVisible();

  const handle = applied.getByRole("button", { name: /^Drag / });
  const target = page.getByRole("region", { name: "Interview" });
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  await page.mouse.move(from!.x + 5, from!.y + 5);
  await page.mouse.down();
  await page.mouse.move(from!.x + 40, from!.y + 10, { steps: 5 });
  await page.mouse.move(to!.x + to!.width / 2, to!.y + 60, { steps: 15 });
  await page.mouse.up();
  await expect(target.getByText(job!.title)).toBeVisible();
  await expect.poll(async () => (await admin.from("applications").select("status").eq("id", app!.id).single()).data?.status).toBe("interview");
  await expect(page.getByRole("definition").filter({ hasText: "100%" })).toBeVisible(); // stats follow the board
  expect(consoleErrors.filter((e) => !/Download the React DevTools|\[Fast Refresh\]/.test(e))).toEqual([]);
  if (shots) await page.screenshot({ path: `${shots}/tracker.png`, fullPage: false });
});
