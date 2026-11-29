"use client";

import { Play } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addBoard, runNow, setBoardActive, setFlag, testBoard } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

const JOBS = [
  { key: "crawl", label: "Crawl boards" },
  { key: "extract", label: "Extract requirements" },
  { key: "demand", label: "Skill demand" },
  { key: "digest", label: "Send digests" },
] as const;

export function RunNow() {
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      {JOBS.map((j) => (
        <Button
          key={j.key}
          size="sm"
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              await runNow(j.key);
              toast(`${j.label}: started.`);
            })
          }
        >
          <Play /> {j.label}
        </Button>
      ))}
    </div>
  );
}

export function FlagToggle({ flag }: { flag: { key: string; enabled: boolean; note: string | null } }) {
  const [on, setOn] = useState(flag.enabled);
  const [pending, start] = useTransition();
  return (
    <label className="flex items-start gap-3 py-2">
      <input
        type="checkbox"
        className="mt-1 size-4 accent-[var(--primary)]"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const v = e.target.checked;
          setOn(v);
          start(() => setFlag(flag.key, v));
        }}
      />
      <span>
        <span className="block font-mono text-meta">{flag.key}</span>
        {flag.note ? <span className="block text-meta text-muted-foreground">{flag.note}</span> : null}
      </span>
    </label>
  );
}

export function BoardToggle({ id, active }: { id: number; active: boolean }) {
  const [on, setOn] = useState(active);
  const [pending, start] = useTransition();
  return (
    <input
      type="checkbox"
      aria-label="Active"
      className="size-4 accent-[var(--primary)]"
      checked={on}
      disabled={pending}
      onChange={(e) => {
        const v = e.target.checked;
        setOn(v);
        start(() => setBoardActive(id, v));
      }}
    />
  );
}

const ATS_OPTIONS = [
  { value: "greenhouse", label: "Greenhouse" },
  { value: "lever", label: "Lever" },
  { value: "ashby", label: "Ashby" },
  { value: "workable", label: "Workable" },
  { value: "smartrecruiters", label: "SmartRecruiters" },
  { value: "recruitee", label: "Recruitee" },
] as const;

export function AddBoard() {
  const [ats, setAts] = useState<(typeof ATS_OPTIONS)[number]["value"]>("greenhouse");
  const [token, setToken] = useState("");
  const [company, setCompany] = useState("");
  const [result, setResult] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-meta">
          ATS
          <select value={ats} onChange={(e) => setAts(e.target.value as typeof ats)} className="h-9 rounded-control border border-input bg-card px-2 text-meta">
            {ATS_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-meta">
          Board token
          <Input className="h-9 w-44" value={token} onChange={(e) => setToken(e.target.value.trim())} placeholder="e.g. razorpay" />
        </label>
        <label className="flex flex-col gap-1 text-meta">
          Company
          <Input className="h-9 w-44" value={company} onChange={(e) => setCompany(e.target.value)} />
        </label>
        <Button size="sm" variant="secondary" disabled={pending || !token} onClick={() => start(async () => {
          const r = await testBoard({ ats_type: ats, token, company });
          setResult(r.ok ? `${r.postings} postings${r.sample.length ? `, e.g. ${r.sample.join("; ")}` : ""}` : r.error);
        })}>
          Test crawl
        </Button>
        <Button size="sm" variant="ghost" disabled={pending || !token} onClick={() => start(async () => {
          const r = await addBoard({ ats_type: ats, token, company });
          setResult(r.ok ? "Added. It's crawled with the others tonight." : (r.error ?? "Couldn't add it."));
        })}>
          Add
        </Button>
      </div>
      {result ? <p className="text-meta text-muted-foreground">{result}</p> : null}
    </div>
  );
}
