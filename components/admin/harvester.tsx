"use client";

import { Play } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { addSource, runHarvest, setSourceStatus } from "@/app/(app)/admin/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";

export function RunHarvest() {
  const [pending, start] = useTransition();
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await runHarvest();
          toast("Harvester: polling due sources, then reading new posts.");
        })
      }
    >
      <Play /> Run harvester
    </Button>
  );
}

const STATUSES = ["active", "candidate", "paused", "blocked"] as const;

export function SourceStatus({ id, status }: { id: string; status: string }) {
  const [value, setValue] = useState(status);
  const [pending, start] = useTransition();
  return (
    <select
      aria-label="Status"
      value={value}
      disabled={pending}
      onChange={(e) => {
        const v = e.target.value as (typeof STATUSES)[number];
        setValue(v);
        start(() => setSourceStatus(id, v));
      }}
      className="h-8 rounded-control border border-input bg-card px-2 text-meta"
    >
      {[...new Set([...STATUSES, status])].map((s) => (
        <option key={s} value={s}>
          {s}
        </option>
      ))}
    </select>
  );
}

export function CandidateActions({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(() => setSourceStatus(id, "active"))}>
        Promote
      </Button>
      <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(() => setSourceStatus(id, "paused"))}>
        Pause
      </Button>
    </div>
  );
}

const KINDS = [
  { value: "telegram_public", label: "Telegram channel", placeholder: "e.g. freshersdunia" },
  { value: "blog_feed", label: "Blog feed", placeholder: "https://example.in/feed/" },
  { value: "career_page", label: "Careers page", placeholder: "https://company.com/careers" },
] as const;

export function AddSource() {
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>("telegram_public");
  const [handle, setHandle] = useState("");
  const [tier, setTier] = useState("B");
  const [result, setResult] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const k = KINDS.find((x) => x.value === kind)!;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1 text-meta">
          Kind
          <select value={kind} onChange={(e) => setKind(e.target.value as typeof kind)} className="h-9 rounded-control border border-input bg-card px-2 text-meta">
            {KINDS.map((x) => (
              <option key={x.value} value={x.value}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-meta">
          Channel or address
          <Input className="h-9 w-64" value={handle} onChange={(e) => setHandle(e.target.value.trim())} placeholder={k.placeholder} />
        </label>
        <label className="flex flex-col gap-1 text-meta">
          Tier
          <select value={tier} onChange={(e) => setTier(e.target.value)} className="h-9 rounded-control border border-input bg-card px-2 text-meta">
            <option value="A">A · every 30–60 min</option>
            <option value="B">B · every 2–6 h</option>
            <option value="C">C · daily</option>
          </select>
        </label>
        <Button size="sm" variant="secondary" disabled={pending || !handle} onClick={() => start(async () => {
          const r = await addSource({ kind, handle, tier });
          setResult(r.ok ? "Added. It's polled on the next tick." : (r.error ?? "Couldn't add it."));
          if (r.ok) setHandle("");
        })}>
          Add source
        </Button>
      </div>
      {result ? <p className="text-meta text-muted-foreground">{result}</p> : null}
    </div>
  );
}
