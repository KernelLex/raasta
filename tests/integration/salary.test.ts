import { afterAll, describe, expect, it, vi } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import type { RunDeps } from "@/lib/ai/run";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { explanationNumbersOk, salaryKey } from "@/lib/salary/core";
import { salaryCheck, THIN } from "@/lib/salary/gather";
import { admin, createTestUser, deleteTestUsers } from "./helpers";

/** Phase 9 acceptance (BUILD.md §17): every number has a source, confidence shown, cache works. */
const keys: string[] = [];
afterAll(async () => {
  await admin.from("salary_cache").delete().in("key", keys);
  await deleteTestUsers();
});

describe("salary check", () => {
  it("posted salaries are the first source; every source is a real job; the cache is reused", async () => {
    // Pick a (role, country) that has enough posted salaries in our data.
    const { data } = await admin.from("jobs").select("title, country, salary_currency").is("added_by", null).not("salary_min", "is", null).not("country", "is", null).limit(500);
    const us = (data ?? []).filter((j) => j.country === "US" && j.salary_currency === "USD");
    expect(us.length).toBeGreaterThan(5);
    const q = { role: "Software Engineer", country: "US", city: "", seniority: "" };
    const key = salaryKey(q.role, q.country, q.city, q.seniority);
    keys.push(key);
    await admin.from("salary_cache").delete().eq("key", key);

    const provider = vi.fn<ProviderCall>(async (route, req) =>
      req.system.includes("PUBLISHED salary")
        ? { text: JSON.stringify({ figures: [] }), model: route.model, usage: emptyUsage(), stopReason: "end_turn", sources: [] }
        : { text: JSON.stringify({ text: "A plain summary with no new numbers." }), model: route.model, usage: emptyUsage(), stopReason: "end_turn" },
    );
    const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };

    const first = await salaryCheck(admin, q, null, deps);
    expect(first.cached).toBe(false);
    const r = first.result;
    expect(r.currency).toBe("USD");
    if (r.stats && r.stats.n >= THIN) expect(provider.mock.calls.some((c) => c[1].system.includes("PUBLISHED salary"))).toBe(false);
    expect(r.stats?.n).toBeGreaterThan(0);
    // Every source is a real posted job with a salary.
    const ids = r.sources.map((s) => s.jobId!).filter(Boolean);
    expect(ids.length).toBe(r.sources.filter((s) => s.kind === "posted").length);
    const { data: jobs } = await admin.from("jobs").select("id, salary_min").in("id", ids);
    expect(jobs?.length).toBe(ids.length);
    expect(jobs!.every((j) => j.salary_min !== null)).toBe(true);
    expect(r.sources.reduce((n, s) => n + s.count, 0)).toBe(r.stats!.n);
    expect(r.confidence).toMatch(/high|medium|low/);

    const calls = provider.mock.calls.length;
    const second = await salaryCheck(admin, q, null, deps);
    expect(second.cached).toBe(true);
    expect(provider.mock.calls.length).toBe(calls);
    expect(second.result).toEqual(r);
  });

  it.runIf(process.env.RUN_LIVE_AI === "1")("live: thin Indian data is filled from cited web sources; the explanation uses only computed numbers", async () => {
    const u = await createTestUser("salary-live", { signIn: false });
    const q = { role: "Data Analyst", country: "IN", city: "Bengaluru", seniority: "entry" };
    keys.push(salaryKey(q.role, q.country, q.city, q.seniority));
    await admin.from("salary_cache").delete().eq("key", keys.at(-1)!);
    const { result } = await salaryCheck(admin, q, u.id, defaultRunDeps());
    expect(result.currency).toBe("INR");
    expect(result.stats).not.toBeNull();
    for (const s of result.sources) expect(s.kind === "posted" ? Boolean(s.jobId) : Boolean(s.url || s.kind !== "web")).toBe(true);
    expect(result.sources.filter((s) => s.kind === "web").every((s) => /^https?:\/\//.test(s.url ?? ""))).toBe(true);
    expect(result.explanation.length).toBeGreaterThan(40);
    expect(result.explanation).toMatch(/LPA/);
    const facts = [result.stats!.p25, result.stats!.median, result.stats!.p75].map((n) => `${Math.round((n / 100_000) * 10) / 10}`);
    expect(explanationNumbersOk(result.explanation.replace(/\b(?:20\d\d)\b/g, ""), [...facts, String(result.stats!.n), "25", "75"])).toBe(true);
    console.log(result.stats, result.confidence, result.sources.length, result.explanation);
  });
});
