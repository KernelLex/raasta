import { afterAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { runApplicationAnswers } from "@/lib/ai/tasks/application-answers";
import { OPEN_QUESTIONS } from "@/lib/applications/questions";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";
import { logApplication, saveDefaults, loadDefaults } from "@/lib/applications/store";
import { trackerStats } from "@/lib/applications/statuses";
import { admin, createTestUser, deleteTestUsers } from "./helpers";

/** Phase 5: application rows link to the exact resume version; RLS keeps them private. */
afterAll(deleteTestUsers);

describe("applications", () => {
  it("links to the exact resume version, one row per job, private to the user", async () => {
    const user = await createTestUser("apps");
    const other = await createTestUser("apps-other");
    const { data: job } = await admin.from("jobs").select("id").eq("is_active", true).is("added_by", null).limit(1).single();
    const { data: v1 } = await admin.from("resume_versions").insert({ user_id: user.id, job_id: job!.id, kind: "tailored", doc: {}, provenance: {}, status: "ready" }).select("id").single();
    const { data: v2 } = await admin.from("resume_versions").insert({ user_id: user.id, job_id: job!.id, kind: "tailored", doc: {}, provenance: {}, status: "ready" }).select("id").single();

    const first = await logApplication(user.client, user.id, { jobId: job!.id, versionId: v1!.id, status: "preparing", via: "web" });
    const second = await logApplication(user.client, user.id, { jobId: job!.id, versionId: v2!.id, status: "applied", via: "web" });
    expect(second).toBe(first); // updated, not duplicated

    const { data: row } = await user.client.from("applications").select("status, resume_version_id, applied_at, via").eq("id", first).single();
    expect(row).toMatchObject({ status: "applied", resume_version_id: v2!.id, via: "web" });
    expect(row?.applied_at).toBeTruthy();

    expect((await other.client.from("applications").select("id").eq("id", first)).data).toEqual([]);
    const sneaky = await other.client.from("applications").update({ status: "offer" }).eq("id", first).select("id");
    expect(sneaky.data ?? []).toEqual([]);
  });

  it("standard answers are stored as typed (user-entered only)", async () => {
    const user = await createTestUser("defaults");
    await saveDefaults(user.client, user.id, { notice_period: "Immediate joiner", expected_pay: "8–10 LPA" });
    const d = await loadDefaults(user.client, user.id);
    expect(d).toMatchObject({ notice_period: "Immediate joiner", expected_pay: "8–10 LPA", work_authorization: "" });
  });

  it("tracker stats", () => {
    const now = Date.parse("2026-11-28T10:00:00Z");
    const s = trackerStats(
      [
        { status: "applied", applied_at: "2026-11-27T10:00:00Z" },
        { status: "interview", applied_at: "2026-11-20T10:00:00Z" },
        { status: "rejected", applied_at: "2026-11-01T10:00:00Z" },
        { status: "saved", applied_at: null },
      ],
      now,
    );
    expect(s).toEqual({ appliedThisWeek: 1, responseRate: 67, interviews: 1, total: 3 });
  });

  // One real Haiku call (< 1¢): drafted answers come back for every question, and each is checked against the vault.
  it.runIf(process.env.RUN_LIVE_AI === "1")("drafts grounded answers from the vault (live)", async () => {
    const user = await createTestUser("answers");
    const vault = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
    const questions = OPEN_QUESTIONS("Synthetic Analytics", "Software Engineer Intern").slice(0, 2);
    const job = { title: "Software Engineer Intern", company: "Synthetic Analytics", description: "Build internal dashboards in React and TypeScript. Work with the data team on Python services.", req: null };
    const { answers, costUsd } = await runApplicationAnswers({ vault, job, questions }, user.id, defaultRunDeps());
    expect(answers.map((a) => a.question)).toEqual(questions);
    for (const a of answers) {
      expect(a.answer.length).toBeGreaterThan(40);
      expect(["ok", "check"]).toContain(a.status);
    }
    expect(costUsd).toBeLessThan(0.01);
  }, 60_000);
});
