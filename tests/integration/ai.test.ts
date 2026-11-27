import { afterAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { MODELS } from "@/lib/ai/router";
import { runPing } from "@/lib/ai/tasks/ping";
import { checkQuota } from "@/lib/quota";
import { admin, createTestUser, deleteTestUsers } from "./helpers";

afterAll(deleteTestUsers);

describe("quota gate against the real database", () => {
  it("a free user over a test quota gets QuotaExceededError; an admin doesn't", async () => {
    const free = await createTestUser("quota-free", { signIn: false });
    const boss = await createTestUser("quota-admin", { signIn: false });
    await admin.from("profiles").update({ role: "admin" }).eq("id", boss.id);

    // One synthetic usage row each for the "ping" task (no AI spend).
    await admin.from("ai_usage").insert([
      { user_id: free.id, task: "ping", provider: "anthropic", model: MODELS.haiku, cost_usd: 0, ok: true },
      { user_id: boss.id, task: "ping", provider: "anthropic", model: MODELS.haiku, cost_usd: 0, ok: true },
    ]);

    const deps = { ...dbQuotaDeps(), limits: { ping: { day: 1, month: 10 } } };
    await expect(checkQuota(free.id, "ping", deps)).rejects.toBeInstanceOf(QuotaExceededError);
    await expect(checkQuota(boss.id, "ping", deps)).resolves.toBeUndefined();
  });
});

// Costs a fraction of a cent. Run with RUN_LIVE_AI=1.
describe.runIf(process.env.RUN_LIVE_AI === "1")("live Claude call", () => {
  it("returns validated JSON and writes a correct ai_usage row with cost", async () => {
    const user = await createTestUser("live-ai", { signIn: false });
    const res = await runPing("raasta", user.id, defaultRunDeps());
    expect(res.output).toEqual({ ok: true, echo: "raasta" });

    const { data } = await admin.from("ai_usage").select("*").eq("user_id", user.id).eq("task", "ping");
    expect(data).toHaveLength(1);
    const row = data![0];
    expect(row).toMatchObject({ provider: "anthropic", model: MODELS.haiku, ok: true });
    expect(row.input_tokens).toBeGreaterThan(0);
    expect(row.output_tokens).toBeGreaterThan(0);
    expect(Number(row.cost_usd)).toBeGreaterThan(0);
    expect(Number(row.cost_usd)).toBeLessThan(0.01);
    expect(row.latency_ms).toBeGreaterThan(0);
    console.info(`live ping: ${row.input_tokens} in / ${row.output_tokens} out, $${row.cost_usd}`);
  });
});
