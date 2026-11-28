import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/app/page-header";
import { AddBoard, BoardToggle, FlagToggle, RunNow } from "@/components/admin/controls";
import { CostChart } from "@/components/admin/cost-chart";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { loadDashboard } from "@/lib/admin/dashboard";
import { requireAdmin } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Admin" };

const usd = (n: number) => `$${n.toFixed(2)}`;
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–");

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lead font-medium">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

const th = "py-2 pr-4 text-left text-meta font-normal text-muted-foreground";
const td = "py-2 pr-4 text-meta";

/** Admin dashboard (BUILD.md §15): budget, cost, users, ingestion, boards, flags, errors. Denser, same tokens. No impersonation. */
export default async function AdminPage() {
  await requireAdmin();
  const d = await loadDashboard();
  const capPct = Math.min(100, (d.budget.monthSpend / d.budget.monthlyHardCapUsd) * 100);

  return (
    <div data-wide className="flex flex-col gap-10">
      <PageHeader title="Admin" description={`${d.userCount} users · ${d.activeJobs.toLocaleString("en-IN")} active jobs`} />

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="flex flex-col gap-2">
          <p className="text-meta text-muted-foreground">AI spend this month</p>
          <p className="font-serif text-title tabular-nums">
            {usd(d.budget.monthSpend)} <span className="text-body text-muted-foreground">of {usd(d.budget.monthlyHardCapUsd)}</span>
          </p>
          <div className="h-1.5 overflow-hidden rounded-chip bg-muted" aria-hidden>
            <div className={capPct >= 80 ? "h-full bg-warning" : "h-full bg-primary"} style={{ width: `${capPct}%` }} />
          </div>
          {capPct >= 80 ? <p className="text-meta text-warning">Close to the hard cap. AI pauses for everyone at {usd(d.budget.monthlyHardCapUsd)}.</p> : null}
        </Card>
        <Card className="flex flex-col gap-1">
          <p className="text-meta text-muted-foreground">Today</p>
          <p className="font-serif text-title tabular-nums">{usd(d.budget.todaySpend)}</p>
          <p className="text-meta text-muted-foreground">User daily budget {usd(d.budget.dailyGlobalUsd)}</p>
        </Card>
        <Card className="flex flex-col gap-1">
          <p className="text-meta text-muted-foreground">Background (system) today</p>
          <p className="font-serif text-title tabular-nums">{usd(d.budget.systemToday)}</p>
          <p className="text-meta text-muted-foreground">Budget {usd(d.budget.systemDailyUsd)}</p>
        </Card>
      </div>

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        <Section title="AI cost per day">
          <CostChart days={d.daily} />
        </Section>
        <Section title="Top tasks this month">
          <table className="w-full">
            <thead>
              <tr>
                <th className={th}>Task</th>
                <th className={`${th} text-right`}>Calls</th>
                <th className={`${th} text-right`}>Cost</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {d.topTasks.map((t) => (
                <tr key={t.task} className="border-t border-border">
                  <td className={`${td} font-mono`}>
                    {t.task}
                    {t.errors ? <span className="ml-2 text-warning">{t.errors} failed</span> : null}
                  </td>
                  <td className={`${td} text-right`}>{t.calls}</td>
                  <td className={`${td} text-right`}>{usd(t.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>

      <Section title="Users" aside={<span className="text-meta text-muted-foreground">Newest 50</span>}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr>
                <th className={th}>Email</th>
                <th className={th}>Signed up</th>
                <th className={th}>Last sign-in</th>
                <th className={`${th} text-right`}>AI this month</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {d.users.map((u) => (
                <tr key={u.id} className="border-t border-border">
                  <td className={td}>
                    {u.email}
                    {u.role === "admin" ? <Chip className="ml-2">Admin</Chip> : null}
                  </td>
                  <td className={td}>{when(u.created_at)}</td>
                  <td className={td}>{when(u.lastActive)}</td>
                  <td className={`${td} text-right`}>{usd(u.costMonth)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section title="Ingestion" aside={<RunNow />}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px]">
            <thead>
              <tr>
                <th className={th}>Source</th>
                <th className={th}>Started</th>
                <th className={`${th} text-right`}>Fetched</th>
                <th className={`${th} text-right`}>New</th>
                <th className={`${th} text-right`}>Updated</th>
                <th className={th}>Status</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {d.runs.map((r) => {
                const errs = Array.isArray(r.errors) ? r.errors.length : 0;
                const board = (r.params as { board?: string } | null)?.board;
                return (
                  <tr key={r.id} className="border-t border-border">
                    <td className={td}>
                      {r.source}
                      {board ? <span className="text-muted-foreground"> · {board}</span> : null}
                    </td>
                    <td className={td}>{when(r.started_at)}</td>
                    <td className={`${td} text-right`}>{r.fetched ?? 0}</td>
                    <td className={`${td} text-right`}>{r.inserted ?? 0}</td>
                    <td className={`${td} text-right`}>{r.updated ?? 0}</td>
                    <td className={td}>{errs ? <span className="text-warning">{errs} error{errs > 1 ? "s" : ""}</span> : r.finished_at ? "Done" : "Running"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="grid gap-8 lg:grid-cols-[3fr_2fr]">
        <Section title={`ATS boards (${d.boards.filter((b) => b.active).length} active)`}>
          <AddBoard />
          <div className="max-h-80 overflow-y-auto rounded-card border border-border">
            <table className="w-full">
              <tbody>
                {d.boards.map((b) => (
                  <tr key={b.id} className="border-t border-border first:border-t-0">
                    <td className="py-2 pl-4 pr-2">
                      <BoardToggle id={b.id} active={Boolean(b.active)} />
                    </td>
                    <td className={td}>{b.company ?? b.token}</td>
                    <td className={`${td} text-muted-foreground`}>
                      {b.ats_type} · {b.token}
                    </td>
                    <td className={`${td} text-muted-foreground`}>{when(b.last_crawled_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
        <div className="flex flex-col gap-8">
          <Section title="Feature flags">
            <Card className="flex flex-col divide-y divide-border py-2">
              {d.flags.map((f) => (
                <FlagToggle key={f.key} flag={f} />
              ))}
            </Card>
          </Section>
          <Section title="Harvester">
            <p className="text-meta text-muted-foreground">Not running yet. It arrives with Phase 3b (needs a server and a search API key, see the owner list).</p>
          </Section>
        </div>
      </div>

      <Section title="Recent errors">
        {d.errors.length ? (
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
            {d.errors.map((e) => (
              <li key={e.id} className="flex flex-col gap-0.5 px-4 py-2">
                <span className="text-meta text-muted-foreground">
                  {when(e.at)} · {e.kind} · {e.method} {e.path}
                </span>
                <span className="font-mono text-meta">{e.message}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-meta text-muted-foreground">No server errors recorded.</p>
        )}
      </Section>
    </div>
  );
}
