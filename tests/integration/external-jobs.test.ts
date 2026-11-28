import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { addExternalJob, ExternalJobError } from "@/lib/jobs/external";
import { admin, createTestUser, deleteTestUsers, type TestUser } from "./helpers";

/**
 * Phase 5 acceptance (BUILD.md §17): a Greenhouse URL, a Lever URL, a generic careers URL and a pasted
 * LinkedIn JD all become tailorable jobs. Real network + small AI calls (~1–2¢). RUN_LIVE_AI=1.
 */
let user: TestUser;
let other: TestUser;
const added: string[] = [];

beforeAll(async () => {
  user = await createTestUser("external");
  other = await createTestUser("external-other");
  await admin.from("profiles").update({ role: "admin" }).eq("id", user.id);
});
afterAll(async () => {
  if (added.length) await admin.from("jobs").delete().in("id", added);
  await deleteTestUsers();
});

async function expectTailorable(jobId: string) {
  added.push(jobId);
  const { data: job } = await admin.from("jobs").select("title, company, description, req, added_by, skills").eq("id", jobId).single();
  expect(job?.added_by).toBe(user.id);
  expect(job?.title.length).toBeGreaterThan(2);
  expect(job?.company.length).toBeGreaterThan(1);
  expect((job?.description ?? "").length).toBeGreaterThan(100);
  const req = job?.req as { must_have_skills?: string[]; responsibilities?: string[] } | null;
  expect(req).not.toBeNull();
  expect((req?.must_have_skills?.length ?? 0) + (req?.responsibilities?.length ?? 0)).toBeGreaterThan(0);
  // Private: the owner sees it, another user doesn't.
  expect((await user.client.from("jobs").select("id").eq("id", jobId)).data).toHaveLength(1);
  expect((await other.client.from("jobs").select("id").eq("id", jobId)).data).toEqual([]);
  return job!;
}

describe.runIf(process.env.RUN_LIVE_AI === "1")("adding jobs from outside Raasta", () => {
  const deps = () => ({ run: defaultRunDeps() });

  it("Greenhouse link → public API (incl. a company site wrapping Greenhouse)", async () => {
    const { data } = await admin.from("jobs").select("source_job_id, ats_board_token, apply_url").eq("ats_type", "greenhouse").eq("is_active", true).is("added_by", null).limit(1).single();
    const url = `https://boards.greenhouse.io/${data!.ats_board_token}/jobs/${data!.source_job_id}`;
    const job = await expectTailorable(await addExternalJob(admin, { userId: user.id, url }, deps()));
    console.info(`greenhouse: ${job.title} @ ${job.company}`);
    if (data!.apply_url && data!.apply_url.includes("gh_jid=")) {
      const viaSite = await addExternalJob(admin, { userId: user.id, url: data!.apply_url }, deps());
      added.push(viaSite);
      const { data: j2 } = await admin.from("jobs").select("ats_type").eq("id", viaSite).single();
      expect(j2?.ats_type).toBe("greenhouse");
    }
  });

  it("Lever link → public API", async () => {
    const { data } = await admin.from("jobs").select("apply_url").eq("ats_type", "lever").eq("is_active", true).is("added_by", null).limit(1).single();
    const job = await expectTailorable(await addExternalJob(admin, { userId: user.id, url: data!.apply_url! }, deps()));
    console.info(`lever: ${job.title} @ ${job.company}`);
  });

  it("generic careers page → Claude web_fetch", async () => {
    const html = await (await fetch("https://www.python.org/jobs/", { headers: { "user-agent": "RaastaBot/1.0" } })).text();
    const path = html.match(/href="(\/jobs\/\d+\/)"/)?.[1];
    expect(path).toBeTruthy();
    const job = await expectTailorable(await addExternalJob(admin, { userId: user.id, url: `https://www.python.org${path}` }, deps()));
    console.info(`web: ${job.title} @ ${job.company}`);
  });

  it("pasted LinkedIn job description → parsed text", async () => {
    const text = `About the job
Junior Data Engineer
Synthetic Analytics Pvt Ltd · Bengaluru, Karnataka, India (Hybrid)

We're hiring a Junior Data Engineer to build and maintain our data pipelines.
What you'll do: build ETL pipelines in Python and SQL, maintain Airflow DAGs, work with analysts on clean datasets, monitor data quality.
What we're looking for: 0–2 years of experience, strong SQL, Python, familiarity with Apache Airflow and a cloud data warehouse. Nice to have: Spark, dbt.
Batch: 2025/2026 graduates in CS, IT or ECE. Minimum 7.0 CGPA.
Show more`;
    const job = await expectTailorable(await addExternalJob(admin, { userId: user.id, text }, deps()));
    expect(job.title).toMatch(/Data Engineer/);
    expect(job.company).toMatch(/Synthetic Analytics/);
  });

  it("LinkedIn links are refused without fetching", async () => {
    await expect(addExternalJob(admin, { userId: user.id, url: "https://www.linkedin.com/jobs/view/4012345678" }, deps())).rejects.toBeInstanceOf(ExternalJobError);
  });
});
