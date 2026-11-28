import { afterAll, describe, expect, it, vi } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import type { RunDeps } from "@/lib/ai/run";
import type { InterviewPrep } from "@/lib/ai/tasks/interview-prep";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { cachedIntel, ensureIntel, generatePrep, practice } from "@/lib/interview/store";
import { companyKey } from "@/lib/jobs/text";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { loadVaultDraft, saveVaultDraft } from "@/lib/vault/store";
import { FIXTURES } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers } from "./helpers";

/** Phase 10 acceptance (BUILD.md §17). */
const companies: string[] = [];
afterAll(async () => {
  await admin.from("company_intel").delete().in("company_key", companies.map(companyKey));
  await deleteTestUsers();
});

describe("company intel cache", () => {
  it("is researched once and shared across users (read through RLS)", async () => {
    const a = await createTestUser("intel-a");
    const b = await createTestUser("intel-b");
    const company = `Synthetic Intel Co ${Date.now()}`;
    companies.push(company);
    const provider = vi.fn<ProviderCall>(async (route) => ({
      text: JSON.stringify({ facts: [{ section: "overview", text: "Makes synthetic things.", date: "", urls: ["https://synthetic-intel.example"] }] }),
      model: route.model,
      usage: emptyUsage(),
      stopReason: "end_turn",
      sources: [{ url: "https://synthetic-intel.example", title: "Home" }],
    }));
    const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };
    const job = { company, company_domain: null, title: "Analyst", country: "IN" };
    expect((await ensureIntel(admin, job, a.id, deps)).cached).toBe(false);
    expect((await ensureIntel(admin, job, b.id, deps)).cached).toBe(true);
    expect(provider).toHaveBeenCalledTimes(1);
    // Both users can read the shared brief; neither can write it.
    expect((await cachedIntel(a.client, company))?.facts[0].urls).toEqual(["https://synthetic-intel.example"]);
    expect((await cachedIntel(b.client, company))?.facts).toHaveLength(1);
    const write = await b.client.from("company_intel").update({ cost_usd: 0 }).eq("company_key", companyKey(company)).select("company_key");
    expect(write.data ?? []).toEqual([]);
  });
});

describe.runIf(process.env.RUN_LIVE_AI === "1")("live (about 10¢)", () => {
  it("real intel is all cited; prep stories cite the user's real bullet ids; practice feedback works", async () => {
    const u = await createTestUser("prep-live");
    const other = await createTestUser("prep-other");
    await saveVaultDraft(u.client, vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth));
    const { data: job } = await admin.from("jobs").select("id, title, company, company_domain, country").eq("is_active", true).is("added_by", null).not("req", "is", null).ilike("title", "%engineer%").limit(1).single();
    companies.push(job!.company);

    const { intel } = await ensureIntel(admin, job!, u.id, defaultRunDeps());
    expect(intel.facts.length).toBeGreaterThan(0);
    const cited = new Set(intel.citations.map((c) => c.url));
    for (const f of intel.facts) {
      expect(f.urls.length).toBeGreaterThan(0);
      for (const url of f.urls) expect(cited.has(url)).toBe(true);
    }

    const id = await generatePrep(admin, u.id, job!.id, defaultRunDeps());
    const { data: row } = await u.client.from("generated_docs").select("content").eq("id", id).single();
    const prep = (row!.content as { prep: InterviewPrep }).prep;
    expect(prep.questions.length).toBeGreaterThanOrEqual(10);
    expect(prep.stories.length).toBeGreaterThan(0);
    const vault = await loadVaultDraft(u.client, u.id);
    const bulletIds = new Set([...vault.experiences, ...vault.projects].flatMap((x) => x.bullets.map((b) => b.id)));
    for (const s of prep.stories) {
      expect(s.source_ids.length).toBeGreaterThan(0);
      for (const sid of s.source_ids) expect(bulletIds.has(sid)).toBe(true);
    }
    for (const q of prep.questions.filter((x) => x.category === "company")) expect(q.citations.length).toBeGreaterThan(0);
    expect((await other.client.from("generated_docs").select("id").eq("id", id)).data).toEqual([]);

    const { doc } = await practice(u.client, u.id, job!.id, prep.questions[0].question, "I would explain how I approached a similar problem in my college project and what I learned from it.", defaultRunDeps());
    expect(doc.feedback.better.length).toBeGreaterThan(40);
    expect(doc.feedback.scores.structure).toBeGreaterThanOrEqual(1);
    console.log("intel facts:", intel.facts.length, "| questions:", prep.questions.length, "| stories:", prep.stories.length, "| story issues:", prep.stories.filter((s) => s.issues.length).length, "| better issues:", doc.feedback.issues.length);
  }, 300_000);
});
