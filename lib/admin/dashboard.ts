import "server-only";
import { dbQuotaDeps } from "@/lib/ai/metering";
import { startOfUtcDay, startOfUtcMonth } from "@/lib/quota";
import { createAdminClient } from "@/lib/supabase/admin";

/** Everything the admin dashboard shows (BUILD.md §15). Secret key: only call after requireAdmin(). No impersonation. */
export async function loadDashboard(now = new Date()) {
  const admin = createAdminClient();
  const deps = dbQuotaDeps();
  const month = startOfUtcMonth(now);
  const day = startOfUtcDay(now);
  const twoWeeks = new Date(day.getTime() - 13 * 86_400_000);

  const [monthSpend, todaySpend, systemToday, usage, profiles, authUsers, runs, boards, flags, errors, activeJobs] = await Promise.all([
    deps.spendSince(month),
    deps.spendSince(day),
    deps.spendSince(day, { systemOnly: true }),
    admin.from("ai_usage").select("created_at, provider, model, task, cost_usd, user_id, ok").gte("created_at", (twoWeeks < month ? twoWeeks : month).toISOString()).limit(20_000),
    admin.from("profiles").select("id, email, full_name, role, created_at").order("created_at", { ascending: false }).limit(50),
    admin.auth.admin.listUsers({ perPage: 200 }),
    admin.from("ingestion_runs").select("id, source, started_at, finished_at, fetched, inserted, updated, errors, params").order("started_at", { ascending: false }).limit(15),
    admin.from("ats_boards").select("id, company, ats_type, token, active, last_crawled_at").order("company"),
    admin.from("feature_flags").select("key, enabled, note").order("key"),
    admin.from("app_errors").select("id, at, kind, path, method, message").order("at", { ascending: false }).limit(20),
    admin.from("jobs").select("id", { count: "exact", head: true }).eq("is_active", true),
  ]);

  const rows = usage.data ?? [];
  // Daily cost, last 14 days, with the per-model split for the hover.
  const days = Array.from({ length: 14 }, (_, i) => new Date(twoWeeks.getTime() + i * 86_400_000).toISOString().slice(0, 10));
  const daily = days.map((d) => {
    const r = rows.filter((x) => (x.created_at ?? "").startsWith(d));
    const byModel: Record<string, number> = {};
    for (const x of r) byModel[x.model] = (byModel[x.model] ?? 0) + Number(x.cost_usd);
    return { day: d, total: r.reduce((s, x) => s + Number(x.cost_usd), 0), calls: r.length, byModel };
  });

  const monthRows = rows.filter((x) => (x.created_at ?? "") >= month.toISOString());
  const taskMap = new Map<string, { calls: number; cost: number; errors: number }>();
  const userCost = new Map<string, number>();
  for (const x of monthRows) {
    const t = taskMap.get(x.task) ?? { calls: 0, cost: 0, errors: 0 };
    t.calls++;
    t.cost += Number(x.cost_usd);
    if (!x.ok) t.errors++;
    taskMap.set(x.task, t);
    if (x.user_id) userCost.set(x.user_id, (userCost.get(x.user_id) ?? 0) + Number(x.cost_usd));
  }
  const topTasks = [...taskMap].map(([task, v]) => ({ task, ...v })).sort((a, b) => b.cost - a.cost).slice(0, 12);

  const lastSignIn = new Map((authUsers.data?.users ?? []).map((u) => [u.id, u.last_sign_in_at ?? null]));
  const users = (profiles.data ?? []).map((p) => ({ ...p, lastActive: lastSignIn.get(p.id) ?? null, costMonth: userCost.get(p.id) ?? 0 }));

  return {
    budget: { monthSpend, todaySpend, systemToday, ...deps.budgets },
    daily,
    topTasks,
    users,
    userCount: authUsers.data?.users.length ?? users.length,
    activeJobs: activeJobs.count ?? 0,
    runs: runs.data ?? [],
    boards: boards.data ?? [],
    flags: flags.data ?? [],
    errors: errors.data ?? [],
  };
}
