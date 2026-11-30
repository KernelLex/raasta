import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeader } from "@/components/app/page-header";
import { AddBoard, BoardToggle, FlagToggle, RunNow } from "@/components/admin/controls";
import { CostChart } from "@/components/admin/cost-chart";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { AddSource, CandidateActions, RunHarvest, SourceStatus } from "@/components/admin/harvester";
import { loadDashboard } from "@/lib/admin/dashboard";
import { loadHarvester } from "@/lib/admin/harvester";
import { requireAdmin } from "@/lib/auth/roles";
import { formatDate } from "@/lib/format/date";

export const metadata: Metadata = { title: "Admin" };

const usd = (n: number) => `$${n.toFixed(2)}`;
const when = (iso: string | null) => (iso ? formatDate(iso, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "–");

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

type Harvest = Awaited<ReturnType<typeof loadHarvester>>;
const KIND_LABEL: Record<string, string> = { telegram_public: "Telegram", blog_feed: "Blog feed", aggregator_api: "Job API", career_page: "Careers page" };
const STAGE_LABEL: [string, string][] = [
  ["captured", "waiting"],
  ["queued_ai", "to read"],
  ["done", "jobs"],
  ["duplicate", "reposts"],
  ["filtered_out", "not jobs (filter)"],
  ["not_job", "not jobs (AI)"],
  ["failed", "failed"],
  ["stale", "expired unread"],
];
const every = (min: number) => (min < 60 ? `${min} min` : min < 1_440 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1_440)} d`);

/** BUILD.md §9A.10: sources with 7-day yield, candidate queue, failures, AI allowance, run now. Kill switches are the harvester* flags. */
function HarvesterPanel({ h }: { h: Harvest }) {
  const pct = Math.min(100, (h.tokens / Math.max(1, h.budget)) * 100);
  const sourceRow = (s: Harvest["active"][number], actions: ReactNode) => (
    <tr key={s.id} className="border-t border-border">
      <td className={td}>{KIND_LABEL[s.kind] ?? s.kind}</td>
      <td className={`${td} max-w-[280px] truncate`} title={s.handle}>
        {s.handle}
        {s.last_error ? <span className="block truncate text-warning">{s.last_error}</span> : null}
      </td>
      <td className={td}>{s.tier}</td>
      <td className={td}>{every(s.poll_interval_min)}</td>
      <td className={td}>{when(s.last_success_at)}</td>
      <td className={`${td} text-right`}>{s.stats.posts}</td>
      <td className={`${td} text-right`}>{s.stats.jobs}</td>
      <td className={`${td} text-right`}>{s.stats.scams ? <span className="text-warning">{s.stats.scams}</span> : 0}</td>
      <td className="py-1 pr-2">{actions}</td>
    </tr>
  );
  const head = (
    <thead>
      <tr>
        <th className={th}>Kind</th>
        <th className={th}>Source</th>
        <th className={th}>Tier</th>
        <th className={th}>Every</th>
        <th className={th}>Last success</th>
        <th className={`${th} text-right`}>Posts 7d</th>
        <th className={`${th} text-right`}>Jobs 7d</th>
        <th className={`${th} text-right`}>Scams 7d</th>
        <th className={th} />
      </tr>
    </thead>
  );

  return (
    <Section title={`Harvester (${h.active.length} active sources)`} aside={<RunHarvest />}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="flex flex-col gap-2">
          <p className="text-meta text-muted-foreground">{h.aiState}</p>
          <p className="font-serif text-title tabular-nums">
            {Math.round(h.tokens / 1000)}K <span className="text-body text-muted-foreground">of {Math.round(h.budget / 1000)}K tokens today</span>
          </p>
          <div className="h-1.5 overflow-hidden rounded-chip bg-muted" aria-hidden>
            <div className={pct >= 90 ? "h-full bg-warning" : "h-full bg-primary"} style={{ width: `${pct}%` }} />
          </div>
          <p className="text-meta text-muted-foreground">Cost $0. Posts wait for tomorrow when the free allowance runs out.</p>
        </Card>
        <Card className="flex flex-col gap-1 md:col-span-2">
          <p className="text-meta text-muted-foreground">Posts captured today · {h.sightingsToday} job sightings</p>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {STAGE_LABEL.filter(([k]) => h.stageCounts[k]).map(([k, label]) => (
              <Chip key={k} tone={k === "failed" ? "warning" : undefined}>
                {h.stageCounts[k]} {label}
              </Chip>
            ))}
            {!Object.keys(h.stageCounts).length ? <span className="text-meta text-muted-foreground">Nothing yet today.</span> : null}
          </div>
        </Card>
      </div>

      {h.candidates.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-body font-medium">Candidates ({h.candidates.length})</h3>
          <p className="text-meta text-muted-foreground">Found through other sources. Polled daily for 7 days, then kept if at least 30% of posts are jobs and few are scams.</p>
          <div className="max-h-72 overflow-auto rounded-card border border-border">
            <table className="w-full min-w-[760px] tabular-nums">
              {head}
              <tbody>{h.candidates.map((s) => sourceRow(s, <CandidateActions id={s.id} />))}</tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-2">
        <AddSource />
        <div className="max-h-[28rem] overflow-auto rounded-card border border-border">
          <table className="w-full min-w-[760px] tabular-nums">
            {head}
            <tbody>{[...h.active, ...h.other].map((s) => sourceRow(s, <SourceStatus id={s.id} status={s.status} />))}</tbody>
          </table>
        </div>
      </div>

      {h.failures.length ? (
        <div className="flex flex-col gap-2">
          <h3 className="text-body font-medium">Recent failed polls</h3>
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border">
            {h.failures.map((f) => (
              <li key={f.id} className="flex flex-col gap-0.5 px-4 py-2">
                <span className="text-meta text-muted-foreground">
                  {when(f.started_at)} · {f.source}
                  {f.http_status ? ` · HTTP ${f.http_status}` : ""}
                </span>
                <span className="font-mono text-meta">{f.error}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Section>
  );
}

/** Admin dashboard (BUILD.md §15): budget, cost, users, ingestion, boards, flags, errors. Denser, same tokens. No impersonation. */
export default async function AdminPage() {
  await requireAdmin();
  const [d, h] = await Promise.all([loadDashboard(), loadHarvester()]);
  const capPct = Math.min(100, (d.budget.monthSpend / d.budget.monthlyHardCapUsd) * 100);

  return (
    <div data-wide className="flex flex-col gap-10">
      <PageHeader title="Admin" description={`${d.userCount} users · ${d.activeJobs.toLocaleString("en-IN")} active jobs`} />

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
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

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[3fr_2fr]">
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

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[3fr_2fr]">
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
        </div>
      </div>

      <HarvesterPanel h={h} />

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
