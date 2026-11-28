import { describe, expect, it } from "vitest";
import { QuotaExceededError } from "@/lib/ai/errors";
import { checkQuota, startOfUtcDay, startOfUtcMonth, type QuotaDeps } from "@/lib/quota";

const NOW = new Date("2026-11-28T10:00:00Z");

function deps(overrides: Partial<QuotaDeps> & { spend?: { all?: number; user?: number; nonAdminToday?: number; system?: number }; count?: number; role?: "user" | "admin" } = {}): QuotaDeps {
  const spend = { all: 0, user: 0, nonAdminToday: 0, system: 0, ...overrides.spend };
  return {
    getRole: async () => overrides.role ?? "user",
    spendSince: async (_since, opts) => (opts?.userId ? spend.user : opts?.excludeAdmins ? spend.nonAdminToday : opts?.systemOnly ? spend.system : spend.all),
    taskCountSince: async () => overrides.count ?? 0,
    now: () => NOW,
    budgets: { monthlyHardCapUsd: 10, dailyGlobalUsd: 1, freeUserMonthlyUsd: 0.5, systemDailyUsd: 0.5 },
    limits: { ping: { day: 2, month: 5 } },
    ...overrides,
  };
}

async function reason(p: Promise<void>) {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof QuotaExceededError) return e.reason;
    throw e;
  }
}

describe("checkQuota", () => {
  it("lets a fresh free user through", async () => {
    expect(await reason(checkQuota("u1", "ping", deps()))).toBeNull();
  });

  it("blocks a free user over the task's daily limit", async () => {
    expect(await reason(checkQuota("u1", "ping", deps({ count: 2 })))).toBe("task_daily_limit");
  });

  it("never applies task limits to admins", async () => {
    expect(await reason(checkQuota("admin", "ping", deps({ role: "admin", count: 999, spend: { user: 99, nonAdminToday: 99 } })))).toBeNull();
  });

  it("stops everyone, admins too, at the monthly hard cap (D-002)", async () => {
    expect(await reason(checkQuota("admin", "ping", deps({ role: "admin", spend: { all: 10 } })))).toBe("monthly_hard_cap");
    expect(await reason(checkQuota(null, "post_extract", deps({ spend: { all: 10.01 } })))).toBe("monthly_hard_cap");
  });

  it("blocks a free user over their monthly budget", async () => {
    expect(await reason(checkQuota("u1", "parse_resume", deps({ spend: { user: 0.5 } })))).toBe("user_monthly_budget");
  });

  it("blocks non-admins once the daily global budget is used", async () => {
    expect(await reason(checkQuota("u1", "parse_resume", deps({ spend: { nonAdminToday: 1 } })))).toBe("daily_global_budget");
  });

  it("lets system tasks through below the hard cap and their daily budget", async () => {
    expect(await reason(checkQuota(null, "post_extract", deps({ spend: { all: 9.99, system: 0.4 } })))).toBeNull();
    expect(await reason(checkQuota(null, "market_pulse", deps({ spend: { system: 0.5 } })))).toBe("system_daily_budget");
  });

  it("gives the UI a friendly message", async () => {
    const err = await checkQuota("u1", "ping", deps({ count: 2 })).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(QuotaExceededError);
    expect((err as QuotaExceededError).userMessage).toMatch(/tomorrow/);
  });

  it("uses UTC day and month boundaries", () => {
    expect(startOfUtcDay(NOW).toISOString()).toBe("2026-11-28T00:00:00.000Z");
    expect(startOfUtcMonth(NOW).toISOString()).toBe("2026-11-01T00:00:00.000Z");
  });
});

describe("burst limit (BUILD.md §16)", () => {
  it("blocks a user who starts too many AI tasks in a minute; admins and system tasks are exempt", async () => {
    expect(await reason(checkQuota("u1", "ping", deps({ burstOk: async () => false })))).toBe("rate_limited");
    expect(await reason(checkQuota("u1", "ping", deps({ burstOk: async () => true })))).toBeNull();
    expect(await reason(checkQuota("admin", "ping", deps({ role: "admin", burstOk: async () => false })))).toBeNull();
    expect(await reason(checkQuota(null, "ping", deps({ burstOk: async () => false })))).toBeNull();
  });
});
