"use client";

import { AlertTriangle, ArrowRight, Check, Copy, Download, Eye, Minus, Plus, RefreshCw, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { approveBullet, rerunCritique, saveAsNewVersion, saveVersionDoc } from "@/app/(app)/tailor/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Textarea } from "@/components/ui/field";
import type { Critique } from "@/lib/ai/tasks/recruiter-critique";
import { TEMPLATES, unverifiedKeys, type Provenance, type ResumeDoc, type TemplateName } from "@/lib/resume/schema";
import { cn } from "@/lib/utils";

type Coverage = { covered: string[]; you_have: string[]; gaps: string[] };

export function TailorEditor(props: {
  versionId: string;
  initialDoc: ResumeDoc;
  initialProvenance: Provenance;
  initialTemplate: TemplateName;
  scoreBefore: number | null;
  initialScore: number | null;
  initialCoverage: Coverage | null;
  initialPages: number | null;
  critique: Critique | null;
  missingRequirements: string[];
  suggestion: string | null;
  sources: Record<string, string>;
  jobId: string | null;
}) {
  const router = useRouter();
  const [doc, setDoc] = useState(props.initialDoc);
  const [provenance, setProvenance] = useState(props.initialProvenance);
  const [template, setTemplate] = useState(props.initialTemplate);
  const [score, setScore] = useState(props.initialScore);
  const [coverage, setCoverage] = useState(props.initialCoverage);
  const [pages, setPages] = useState(props.initialPages);
  const [critique, setCritique] = useState(props.critique);
  const [edited, setEdited] = useState<Set<string>>(new Set());
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);
  const [openSource, setOpenSource] = useState<string | null>(null);
  const [busy, startBusy] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ doc, edited, template });
  useEffect(() => {
    latest.current = { doc, edited, template };
  });

  const pending = unverifiedKeys(provenance);

  const save = useCallback(async () => {
    setSaving(true);
    const { doc: d, edited: e, template: t } = latest.current;
    const res = await saveVersionDoc({ versionId: props.versionId, doc: d, editedKeys: [...e], template: t });
    setSaving(false);
    if (!res.ok) return toast(res.error);
    setProvenance(res.provenance);
    setScore(res.ats.total);
    setCoverage(res.ats.coverage);
    setPages(res.pages);
    setDirty(false);
    setPreviewKey((k) => k + 1);
    if (res.removed.length) toast(`Removed items not in your vault: ${res.removed.join(", ")}`);
  }, [props.versionId]);

  const schedule = useCallback(() => {
    setDirty(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(), 1200);
  }, [save]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  const editBullet = (kind: "experience" | "projects", itemIdx: number, bulletIdx: number, text: string) => {
    setDoc((d) => {
      const next = structuredClone(d);
      const item = kind === "experience" ? next.experience[itemIdx] : next.projects[itemIdx];
      const b = item.bullets[bulletIdx];
      b.text = text;
      setEdited((s) => new Set(s).add(b.id));
      return next;
    });
    schedule();
  };
  const removeBullet = (kind: "experience" | "projects", itemIdx: number, bulletIdx: number) => {
    setDoc((d) => {
      const next = structuredClone(d);
      (kind === "experience" ? next.experience[itemIdx] : next.projects[itemIdx]).bullets.splice(bulletIdx, 1);
      return next;
    });
    schedule();
  };

  const approve = (key: string) =>
    startBusy(async () => {
      const res = await approveBullet(props.versionId, key);
      if (res.ok) setProvenance(res.provenance);
    });

  const bulletRows = (kind: "experience" | "projects", itemIdx: number, bullets: ResumeDoc["experience"][number]["bullets"]) =>
    bullets.map((b, j) => {
      const p = provenance[b.id];
      const unverified = p?.status === "unverified";
      return (
        <li key={b.id} className={cn("flex flex-col gap-1.5 rounded-control border-l-2 pl-3", unverified ? "border-warning" : "border-transparent")}>
          <div className="flex items-start gap-2">
            <Textarea aria-label={`Point ${j + 1}`} rows={1} className="min-h-10 flex-1" value={b.text} onChange={(e) => editBullet(kind, itemIdx, j, e.target.value)} />
            <button type="button" aria-label="Remove point" title="Remove point" onClick={() => removeBullet(kind, itemIdx, j)} className="mt-2 inline-flex size-7 items-center justify-center rounded-control text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
              <X className="size-4 stroke-[1.5]" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-meta">
            {unverified ? (
              <>
                <span className="inline-flex items-center gap-1 text-warning">
                  <AlertTriangle className="size-3.5 stroke-[1.5]" aria-hidden /> {p.reasons.join(". ")}
                </span>
                <Button size="sm" variant="secondary" onClick={() => approve(b.id)} disabled={busy}>
                  <Check /> It&apos;s true, approve
                </Button>
              </>
            ) : p?.status === "approved" ? (
              <Chip tone="positive">
                <Check /> Approved by you
              </Chip>
            ) : null}
            {b.source_bullet_ids.length ? (
              <button type="button" onClick={() => setOpenSource(openSource === b.id ? null : b.id)} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
                <Eye className="size-3.5 stroke-[1.5]" aria-hidden /> {openSource === b.id ? "Hide source" : "Show source"}
              </button>
            ) : null}
          </div>
          {openSource === b.id ? (
            <ul className="flex flex-col gap-1 rounded-control bg-muted px-3 py-2 text-meta text-muted-foreground">
              {b.source_bullet_ids.map((id) => (
                <li key={id}>From your vault: “{props.sources[id] ?? "not found"}”</li>
              ))}
            </ul>
          ) : null}
        </li>
      );
    });

  const delta = score !== null && props.scoreBefore !== null ? score - props.scoreBefore : null;
  const canDownload = pending.length === 0 && !dirty && !saving;

  return (
    <div data-wide className="flex flex-col gap-6">
      {/* ── Score strip ── */}
      <div className="flex flex-col gap-4 rounded-card border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-baseline gap-3">
            <span className="text-meta text-muted-foreground">ATS score for this job</span>
            <span className="text-title font-medium tabular-nums text-muted-foreground">{props.scoreBefore ?? "–"}</span>
            <ArrowRight className="size-4 self-center stroke-[1.5] text-muted-foreground" aria-hidden />
            <span className="text-title font-medium tabular-nums text-primary">{score ?? "–"}</span>
            {delta !== null && delta !== 0 ? <span className={cn("text-meta tabular-nums", delta > 0 ? "text-primary" : "text-destructive")}>{delta > 0 ? `+${delta}` : delta}</span> : null}
          </div>
          {critique ? (
            <Chip tone={critique.verdict === "shortlist" ? "positive" : critique.verdict === "maybe" ? "warning" : "danger"}>
              Recruiter: {critique.verdict === "shortlist" ? "would shortlist" : critique.verdict === "maybe" ? "maybe" : "would pass"}
            </Chip>
          ) : null}
        </div>
        {coverage ? (
          <div className="flex flex-wrap gap-1.5">
            {coverage.covered.map((s) => (
              <Chip key={`c-${s}`} tone="positive"><Check /> {s}</Chip>
            ))}
            {coverage.you_have.map((s) => (
              <Chip key={`y-${s}`} tone="warning" title="In your vault but not on this resume"><Plus /> {s}: you have this, add it</Chip>
            ))}
            {coverage.gaps.map((s) => (
              <Link key={`g-${s}`} href="/insights"><Chip><Minus /> {s}: gap</Chip></Link>
            ))}
          </div>
        ) : null}
        {critique ? (
          <details className="text-meta">
            <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
              {critique.reason} {critique.issues.length ? `(${critique.issues.length} notes)` : ""}
            </summary>
            <ul className="mt-2 flex flex-col gap-1.5">
              {critique.issues.map((i, k) => (
                <li key={k} className="text-muted-foreground">
                  <span className={cn("font-medium", i.severity === "high" ? "text-destructive" : i.severity === "medium" ? "text-warning" : "text-foreground")}>{i.target_id}</span>: {i.problem}. <span className="text-foreground">{i.fix}</span>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        {props.missingRequirements.length ? (
          <p className="text-meta text-muted-foreground">
            Honest gaps for this job (not on your resume, never faked): {props.missingRequirements.join(", ")}
          </p>
        ) : null}
        {props.suggestion ? <p className="text-meta text-primary">{props.suggestion}</p> : null}
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]">
        {/* ── Editor ── */}
        <div className="flex flex-col gap-8 pb-24">
          {pending.length ? (
            <p className="flex items-start gap-2 rounded-card bg-warning/12 px-4 py-3 text-body text-warning">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 stroke-[1.5]" aria-hidden />
              {pending.length === 1 ? "One point needs" : `${pending.length} points need`} a look before you can download. Each says why. Edit it, or approve it if it&apos;s true.
            </p>
          ) : null}

          {doc.summary !== undefined ? (
            <section className="flex flex-col gap-2">
              <h2 className="text-section font-medium">Summary</h2>
              <Textarea
                aria-label="Summary"
                value={doc.summary}
                className={cn(provenance.summary?.status === "unverified" && "border-warning")}
                onChange={(e) => {
                  setDoc((d) => ({ ...d, summary: e.target.value }));
                  setEdited((s) => new Set(s).add("summary"));
                  schedule();
                }}
              />
              {provenance.summary?.status === "unverified" ? (
                <div className="flex flex-wrap items-center gap-2 text-meta text-warning">
                  <AlertTriangle className="size-3.5 stroke-[1.5]" aria-hidden /> {provenance.summary.reasons.join(". ")}
                  <Button size="sm" variant="secondary" onClick={() => approve("summary")} disabled={busy}><Check /> It&apos;s true, approve</Button>
                </div>
              ) : null}
            </section>
          ) : null}

          {doc.experience.length ? (
            <section className="flex flex-col gap-4">
              <h2 className="text-section font-medium">Experience</h2>
              {doc.experience.map((e, i) => (
                <div key={e.id} className="flex flex-col gap-2">
                  <p className="text-body font-medium">{e.title}, {e.company}</p>
                  <ul className="flex flex-col gap-3">{bulletRows("experience", i, e.bullets)}</ul>
                </div>
              ))}
            </section>
          ) : null}

          {doc.projects.length ? (
            <section className="flex flex-col gap-4">
              <h2 className="text-section font-medium">Projects</h2>
              {doc.projects.map((p, i) => (
                <div key={p.id} className="flex flex-col gap-2">
                  <p className="text-body font-medium">{p.name}{p.tech.length ? <span className="font-normal text-muted-foreground"> · {p.tech.join(", ")}</span> : null}</p>
                  <ul className="flex flex-col gap-3">{bulletRows("projects", i, p.bullets)}</ul>
                </div>
              ))}
            </section>
          ) : null}

          <section className="flex flex-col gap-2">
            <h2 className="text-section font-medium">Skills</h2>
            {doc.skills.map((g, gi) => (
              <p key={g.group} className="text-body">
                <span className="font-medium">{g.group}:</span> {g.items.join(", ")}
                <span className="sr-only"> group {gi + 1}</span>
              </p>
            ))}
            <p className="text-meta text-muted-foreground">Skills come only from your vault. Change them there.</p>
          </section>

          {props.jobId ? (
            <Link href={`/tailor/new?job=${props.jobId}`} className="text-meta text-primary hover:underline">
              Change what&apos;s included and make a new one
            </Link>
          ) : null}
        </div>

        {/* ── Preview ── */}
        <aside className="flex flex-col gap-3 lg:sticky lg:top-8 lg:self-start" aria-label="Preview">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <select
                aria-label="Template"
                value={template}
                onChange={(e) => {
                  setTemplate(e.target.value as TemplateName);
                  schedule();
                }}
                className="h-8 rounded-control border border-input bg-card px-2 text-meta"
              >
                {TEMPLATES.map((t) => (
                  <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
                ))}
              </select>
              <Chip tone={pages === 1 ? "positive" : "danger"}>{pages === 1 ? <Check /> : <AlertTriangle />} {pages ?? "?"} {pages === 1 ? "page" : "pages"}</Chip>
            </div>
            <span className="text-meta text-muted-foreground" aria-live="polite">{saving ? "Saving…" : dirty ? "Unsaved" : "Saved"}</span>
          </div>
          <iframe key={previewKey} title="Resume preview" src={`/api/render/${props.versionId}/pdf?inline=1&template=${template}&v=${previewKey}#toolbar=0&navpanes=0&view=FitH`} className="h-[78vh] w-full rounded-card border border-border bg-paper shadow-paper" />
          <div className="flex flex-wrap gap-2">
            <a
              href={canDownload ? `/api/render/${props.versionId}/pdf` : undefined}
              aria-disabled={!canDownload}
              className={cn(buttonVariants({ variant: "primary" }), !canDownload && "pointer-events-none opacity-50")}
              title={canDownload ? undefined : "Approve or edit the highlighted points first"}
            >
              <Download /> Download PDF
            </a>
            <a href={canDownload ? `/api/render/${props.versionId}/docx` : undefined} aria-disabled={!canDownload} className={cn(buttonVariants({ variant: "secondary" }), !canDownload && "pointer-events-none opacity-50")}>
              Word (.docx)
            </a>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                startBusy(async () => {
                  const r = await saveAsNewVersion(props.versionId);
                  if (r.ok) router.push(`/tailor/${r.id}`);
                })
              }
            >
              <Copy /> Save as new version
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() =>
                startBusy(async () => {
                  const r = await rerunCritique(props.versionId);
                  if (r.ok) setCritique(r.critique);
                  else toast(r.error);
                })
              }
            >
              <RefreshCw /> Fresh recruiter review
            </Button>
          </div>
        </aside>
      </div>
    </div>
  );
}
