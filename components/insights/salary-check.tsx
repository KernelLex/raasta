"use client";

import { ExternalLink, IndianRupee, Wallet } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { startSalaryCheck } from "@/app/(app)/insights/actions";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import { Input } from "@/components/ui/field";
import { SENIORITY, SENIORITY_LABEL } from "@/lib/preferences/schema";
import { askPosition, formatPay, formatRange, type SalaryResult } from "@/lib/salary/core";

export type SalaryDoc = { version: 1; ask: number | null; result: SalaryResult; cached: boolean };

const CONFIDENCE = { high: { tone: "positive", word: "High confidence" }, medium: { tone: "warning", word: "Medium confidence" }, low: { tone: "neutral", word: "Low confidence" } } as const;
const KIND_WORD: Record<string, string> = { posted: "posted on job listings", web: "web-sourced", adzuna: "from Adzuna", jsearch: "from JSearch" };
const POSITION = { below: "below the typical range", within: "within the typical range", above: "above the typical range" } as const;

const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

/** Salary reality check (BUILD.md §14/E2): range, median, where your ask sits, confidence and every source. */
export function SalaryCheck({ defaults, latest }: { defaults: { roles: string[]; cities: string[]; country: string; countryName: string; currency: string; seniority: string }; latest: SalaryDoc | null }) {
  const router = useRouter();
  const [role, setRole] = useState(latest?.result.role ?? defaults.roles[0] ?? "");
  const [city, setCity] = useState(latest?.result.city ?? defaults.cities[0] ?? "");
  const [level, setLevel] = useState(latest?.result.seniority ?? defaults.seniority);
  const inr = defaults.currency === "INR";
  const [ask, setAsk] = useState(latest?.ask ? String(inr ? latest.ask / 100_000 : latest.ask) : "");
  const [task, setTask] = useState<TaskSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const onDone = useCallback(() => {
    setTask(null);
    router.refresh();
  }, [router]);

  const run = () =>
    start(async () => {
      setError(null);
      const res = await startSalaryCheck({ role, country: defaults.country, city, seniority: level as (typeof SENIORITY)[number] | "", ask: ask ? Number(ask) : null });
      if (res.ok) setTask(res.task);
      else setError(res.error);
    });

  return (
    <div className="flex flex-col gap-5">
      <Card className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5 text-meta font-medium">
            Role
            <Input list="salary-roles" value={role} onChange={(e) => setRole(e.target.value)} className="h-9" />
            <datalist id="salary-roles">{defaults.roles.map((r) => <option key={r} value={r} />)}</datalist>
          </label>
          <label className="flex flex-col gap-1.5 text-meta font-medium">
            Where
            <select value={city} onChange={(e) => setCity(e.target.value)} className="h-9 rounded-control border border-input bg-card px-3 text-body font-normal">
              <option value="">All of {defaults.countryName}</option>
              {[...new Set([...defaults.cities, latest?.result.city ?? ""])].filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-meta font-medium">
            Level
            <select value={level} onChange={(e) => setLevel(e.target.value)} className="h-9 rounded-control border border-input bg-card px-3 text-body font-normal">
              <option value="">Any level</option>
              {SENIORITY.map((s) => <option key={s} value={s}>{SENIORITY_LABEL[s]}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1.5 text-meta font-medium">
            Your expected pay ({inr ? "LPA" : `${defaults.currency} a year`}, optional)
            <Input inputMode="decimal" value={ask} onChange={(e) => setAsk(e.target.value.replace(/[^\d.]/g, ""))} placeholder={inr ? "e.g. 8" : "e.g. 85000"} className="h-9" />
          </label>
        </div>
        {task ? (
          <TaskProgress initial={task} onDone={onDone} onRetry={run} />
        ) : (
          <Button variant="secondary" className="self-start" onClick={run} disabled={pending || role.trim().length < 2}>
            {inr ? <IndianRupee /> : <Wallet />} Check the pay
          </Button>
        )}
        {error ? <p className="text-meta text-destructive">{error}</p> : null}
      </Card>
      {latest ? <SalaryResultView doc={latest} /> : null}
    </div>
  );
}

function SalaryResultView({ doc }: { doc: SalaryDoc }) {
  const r = doc.result;
  const s = r.stats;
  if (!s) return <p className="text-body text-muted-foreground">{r.explanation}</p>;
  const lo = s.p25 * 0.6;
  const hi = Math.max(s.p75 * 1.4, doc.ask ? doc.ask * 1.1 : 0);
  const pct = (v: number) => `${Math.min(100, Math.max(0, ((v - lo) / (hi - lo)) * 100))}%`;
  const pos = doc.ask ? askPosition(doc.ask, s) : null;
  // Real postings first, web last (stored JSON doesn't keep key order).
  const kinds = ["posted", "adzuna", "jsearch", "web"].filter((k) => s.byKind[k]).map((k) => `${s.byKind[k]} ${KIND_WORD[k]}`);

  return (
    <Card className="flex flex-col gap-5" aria-label="Salary result">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-meta text-muted-foreground">
            Typical pay for {r.role}
            {r.seniority ? ` (${r.seniority})` : ""} in {r.city || r.country}
          </p>
          <p className="font-serif text-title font-medium tabular-nums">{formatRange(s.p25, s.p75, s.currency)}</p>
          <p className="text-meta text-muted-foreground tabular-nums">Median {formatPay(s.median, s.currency)}</p>
        </div>
        {r.confidence ? <Chip tone={CONFIDENCE[r.confidence].tone}>{CONFIDENCE[r.confidence].word}</Chip> : null}
      </div>

      <div className="flex flex-col gap-2">
        <div className="relative h-2 rounded-chip bg-muted" aria-hidden>
          <div className="absolute inset-y-0 rounded-chip bg-primary/40" style={{ left: pct(s.p25), right: `calc(100% - ${pct(s.p75)})` }} />
          <div className="absolute inset-y-[-3px] w-0.5 bg-primary" style={{ left: pct(s.median) }} />
          {doc.ask ? <div className="absolute -top-1.5 size-5 -translate-x-1/2 rounded-chip border-2 border-card bg-foreground" style={{ left: pct(doc.ask) }} /> : null}
        </div>
        {doc.ask && pos ? (
          <p className="text-body">
            Your ask of <span className="font-medium tabular-nums">{formatPay(doc.ask, s.currency)}</span> is {POSITION[pos]}.
          </p>
        ) : null}
      </div>

      <p className="text-body text-muted-foreground">{r.explanation}</p>
      <p className="text-meta text-muted-foreground">
        Based on {s.n} salaries: {kinds.join(", ")}.
      </p>

      <details className="text-meta">
        <summary className="cursor-pointer select-none text-muted-foreground">Sources ({r.sources.length})</summary>
        <ul className="mt-3 flex flex-col gap-1.5">
          {r.sources.map((src) => (
            <li key={src.jobId ?? src.url ?? src.label} className="flex flex-wrap items-baseline gap-x-2">
              {src.kind === "posted" && src.jobId ? (
                <Link href={`/jobs/${src.jobId}`} className="text-primary hover:underline">{src.label}</Link>
              ) : src.url ? (
                <a href={src.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                  <ExternalLink className="size-3.5 stroke-[1.5]" aria-hidden /> {src.label || host(src.url)}
                </a>
              ) : (
                <span>{src.label}</span>
              )}
              <span className="tabular-nums text-muted-foreground">{src.range}</span>
              <span className="text-muted-foreground">· {src.kind === "web" ? "web-sourced" : src.kind === "posted" ? "posted salary" : src.kind}</span>
            </li>
          ))}
        </ul>
      </details>
    </Card>
  );
}
