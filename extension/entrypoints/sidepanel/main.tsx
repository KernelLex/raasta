import { CheckCircle2, ExternalLink, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { browser } from "wxt/browser";
import { Button, buttonVariants } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Input, Textarea } from "@/components/ui/field";
import { planField, type Plan } from "@/lib/extension/answers";
import { answersOutput, matchJobOutput, meSchema, tailorOutput, taskOutput, type FormAnswer, type MatchJobOutput, type Me } from "@/lib/extension/contract";
import { api, apiBytes, ApiError, getToken, setToken } from "../../src/api";
import { APP_URL } from "../../src/config";
import { STANDARD_KINDS, type ScannedField } from "../../src/fields";
import { toBase64, type Broadcast, type FillResult, type ScanResult, type ToBackground, type ToContent } from "../../src/messages";
import { Connect } from "../../src/ui/connect";
import { mount } from "../../src/ui/mount";

/**
 * Side panel (BUILD.md §12.3 step 3): the fields Raasta will fill, answers for custom questions (editable),
 * the resume to attach, and one "Fill the form" button. Submitting is always the user's job.
 */
const KIND_LABEL: Partial<Record<ScannedField["kind"], string>> = {
  first_name: "First name",
  last_name: "Last name",
  full_name: "Full name",
  email: "Email",
  phone: "Phone",
  location: "Location",
  linkedin: "LinkedIn",
  github: "GitHub",
  portfolio: "Website",
  current_company: "Current company",
  current_title: "Current title",
};

type Row = { field: ScannedField; plan: Plan; value: string; answer?: FormAnswer };
type Phase = { kind: "loading" } | { kind: "unsupported" } | { kind: "error"; message: string } | { kind: "ready" };

/** The tab this panel works on. `?tab=` exists for tests; normally it's the active tab. */
async function targetTab(): Promise<number | null> {
  const fromUrl = Number(new URLSearchParams(location.search).get("tab"));
  if (fromUrl) return fromUrl;
  const [t] = await browser.tabs.query({ active: true, currentWindow: true });
  return t?.id ?? null;
}

function SidePanel() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [tabId, setTabId] = useState<number | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [match, setMatch] = useState<MatchJobOutput | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [versionId, setVersionId] = useState<string | null>(null);
  const [tailoring, setTailoring] = useState<{ progress: number; message: string } | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [filling, setFilling] = useState(false);
  const [notice, setNotice] = useState<{ tone: "positive" | "warning"; text: string } | null>(null);
  const [logged, setLogged] = useState(false);
  const loadSeq = useRef(0);

  const load = useCallback(async (tabId: number | null) => {
    if (tabId === null) return setPhase({ kind: "unsupported" });
    const seq = ++loadSeq.current;
    let result: ScanResult | undefined;
    try {
      result = (await browser.tabs.sendMessage(tabId, { type: "raasta:scan" } satisfies ToContent)) as ScanResult | undefined;
    } catch {
      result = undefined;
    }
    if (seq !== loadSeq.current) return;
    if (!result) return setPhase({ kind: "unsupported" });
    setScan(result);
    try {
      const m = await api("match-job", matchJobOutput, { url: result.url, title: result.job.title, company: result.job.company, text: result.job.text });
      if (seq !== loadSeq.current) return;
      setMatch(m);
      setLogged(m.application?.status === "applied");
      setRows(
        result.fields
          .filter((f) => f.kind !== "cover_letter")
          .map((field) => {
            const plan = planField(field, m.profile);
            // A "Cover letter" text box gets the cover letter written in Raasta (Phase 8).
            if (field.control === "textarea" && /cover letter/i.test(field.label) && m.coverLetter?.ready) return { field, plan: { value: m.coverLetter.text, source: "standard" as const }, value: m.coverLetter.text };
            return { field, plan, value: plan.value };
          }),
      );
      const ready = m.versions.filter((v) => v.status === "ready");
      const pick = ready.find((v) => v.unverified === 0) ?? ready[0] ?? null;
      setVersionId(pick?.id ?? null);
      setPhase({ kind: "ready" });
      await browser.runtime.sendMessage({ type: "raasta:context", tabId, jobId: m.job.id, versionId: pick?.id ?? null } satisfies ToBackground);
    } catch (err) {
      if (seq === loadSeq.current) setPhase({ kind: "error", message: err instanceof ApiError ? err.message : "Something went wrong. Please try again." });
    }
  }, []);

  useEffect(() => {
    void (async () => {
      const tab = await targetTab();
      setTabId(tab);
      if (!(await getToken())) return setMe(null);
      try {
        setMe(await api("me", meSchema));
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) await setToken(null);
        return setMe(null);
      }
      await load(tab);
    })();
  }, [load]);

  /** Re-read the page from a button or a page change: show "Reading…" first. */
  const reload = useCallback(() => {
    setPhase({ kind: "loading" });
    setNotice(null);
    void load(tabId);
  }, [load, tabId]);

  // The page changed (navigated, or the user submitted): rescan; the background tells us when it logged the application.
  useEffect(() => {
    const listener = (raw: unknown) => {
      const msg = raw as Broadcast;
      if (msg?.tabId !== tabId) return;
      if (msg.type === "raasta:logged") {
        setLogged(true);
        setNotice({ tone: "positive", text: "Application logged in your tracker." });
      } else if (msg.type === "raasta:page-changed" && !logged) reload();
    };
    browser.runtime.onMessage.addListener(listener);
    return () => browser.runtime.onMessage.removeListener(listener);
  }, [tabId, reload, logged]);

  const chooseVersion = async (id: string | null) => {
    setVersionId(id);
    if (match && tabId !== null) await browser.runtime.sendMessage({ type: "raasta:context", tabId, jobId: match.job.id, versionId: id } satisfies ToBackground);
  };

  const tailor = async () => {
    if (!match) return;
    try {
      const { taskId } = await api("tailor", tailorOutput, { jobId: match.job.id });
      setTailoring({ progress: 0, message: "Starting…" });
      for (;;) {
        await new Promise((r) => setTimeout(r, 2000));
        const t = await api(`task/${taskId}`, taskOutput);
        setTailoring({ progress: t.progress, message: t.message ?? "" });
        if (t.status === "done" || t.status === "failed") {
          setTailoring(null);
          if (t.status === "failed") setNotice({ tone: "warning", text: t.message ?? "Tailoring didn't finish. Try again in Raasta." });
          reload();
          return;
        }
      }
    } catch (err) {
      setTailoring(null);
      setNotice({ tone: "warning", text: err instanceof ApiError ? err.message : "Couldn't start tailoring." });
    }
  };

  const openRows = rows.filter((r) => r.plan.source === "open");

  const draft = async () => {
    if (!match || !openRows.length) return;
    setDrafting(true);
    try {
      const { answers } = await api("answers", answersOutput, { jobId: match.job.id, questions: openRows.slice(0, 12).map((r) => ({ id: r.field.id, label: r.field.label })) });
      const byId = new Map(answers.map((a) => [a.id, a]));
      setRows((rs) => rs.map((r) => (byId.has(r.field.id) ? { ...r, answer: byId.get(r.field.id), value: r.value || byId.get(r.field.id)!.answer || "" } : r)));
    } catch (err) {
      setNotice({ tone: "warning", text: err instanceof ApiError ? err.message : "Couldn't draft answers." });
    } finally {
      setDrafting(false);
    }
  };

  const version = match?.versions.find((v) => v.id === versionId) ?? null;
  const resumeField = rows.find((r) => r.field.kind === "resume");
  const hasCoverInput = Boolean(scan?.fields.some((f) => f.kind === "cover_letter"));
  const resumeBlocked = Boolean(version && version.unverified > 0);

  const fill = async () => {
    if (tabId === null) return;
    setFilling(true);
    setNotice(null);
    try {
      let resume: { name: string; base64: string } | null = null;
      if (resumeField && version && version.status === "ready" && !resumeBlocked) {
        const file = await apiBytes(`resume/${version.id}`);
        resume = { name: file.name, base64: toBase64(file.bytes) };
      }
      let coverLetter: { name: string; base64: string } | null = null;
      if (hasCoverInput && match?.coverLetter?.ready) {
        const file = await apiBytes(`letter/${match.coverLetter.id}`);
        coverLetter = { name: file.name, base64: toBase64(file.bytes) };
      }
      const values = rows.filter((r) => r.plan.source !== "sensitive" && r.plan.source !== "file" && r.value.trim()).map((r) => ({ id: r.field.id, value: r.value }));
      const res = (await browser.tabs.sendMessage(tabId, { type: "raasta:fill", values, resume, coverLetter } satisfies ToContent)) as FillResult;
      const kept = res.skipped.filter((s) => s.reason === "already_filled").length;
      const parts = [`Filled ${res.filled.length} field${res.filled.length === 1 ? "" : "s"}`];
      if (res.resume === "attached") parts.push(res.coverLetter === "attached" ? "attached your resume and cover letter" : "attached your resume");
      else if (res.coverLetter === "attached") parts.push("attached your cover letter");
      setNotice({
        tone: "positive",
        text: `${parts.join(" and ")}.${kept ? ` Kept ${kept} you'd already filled.` : ""} Check the page, then click Submit yourself.`,
      });
    } catch (err) {
      setNotice({ tone: "warning", text: err instanceof ApiError ? err.message : "Couldn't fill this page. Reload it and try again." });
    } finally {
      setFilling(false);
    }
  };

  const details = useMemo(() => rows.filter((r) => STANDARD_KINDS.includes(r.field.kind)), [rows]);
  const questions = useMemo(() => rows.filter((r) => !STANDARD_KINDS.includes(r.field.kind) && r.field.kind !== "resume"), [rows]);
  const sensitive = questions.filter((r) => r.plan.source === "sensitive");
  const setValue = (id: string, value: string) => setRows((rs) => rs.map((r) => (r.field.id === id ? { ...r, value } : r)));

  if (me === undefined) return <Shell><p className="text-meta text-muted-foreground">Checking…</p></Shell>;
  if (me === null) return <Shell><Connect onConnected={(m) => {
    setMe(m);
    void load(tabId);
  }} /></Shell>;

  return (
    <Shell>
      {phase.kind === "loading" ? <p className="text-meta text-muted-foreground">Reading this page…</p> : null}
      {phase.kind === "unsupported" ? (
        <div className="flex flex-col gap-2">
          <h1 className="font-serif text-section font-medium">Nothing to fill here</h1>
          <p className="text-meta text-muted-foreground">Open a job application on Greenhouse, Lever or Ashby. Raasta doesn&apos;t work on LinkedIn, Indeed, Naukri or Glassdoor.</p>
          <Button variant="ghost" size="sm" className="self-start" onClick={reload}>
            <RefreshCw className="stroke-[1.5]" /> Check again
          </Button>
        </div>
      ) : null}
      {phase.kind === "error" ? (
        <div className="flex flex-col gap-2">
          <p className="text-body text-destructive">{phase.message}</p>
          <Button variant="ghost" size="sm" className="self-start" onClick={reload}>
            <RefreshCw className="stroke-[1.5]" /> Try again
          </Button>
        </div>
      ) : null}

      {phase.kind === "ready" && match && scan ? (
        <div className="flex flex-col gap-6 pb-44">
          <header>
            <h1 className="font-serif text-section font-medium">{match.job.title}</h1>
            <p className="text-meta text-muted-foreground">{match.job.company}</p>
            {logged ? (
              <Chip tone="positive" className="mt-2">
                <CheckCircle2 /> Applied · in your tracker
              </Chip>
            ) : null}
          </header>

          <section className="flex flex-col gap-2" aria-label="Resume">
            <h2 className="text-meta font-medium">Resume</h2>
            {match.versions.some((v) => v.status === "ready") ? (
              <select
                aria-label="Resume to attach"
                value={versionId ?? ""}
                onChange={(e) => void chooseVersion(e.target.value || null)}
                className="h-10 rounded-control border border-input bg-card px-3 text-body"
              >
                {match.versions
                  .filter((v) => v.status === "ready")
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.title}
                      {v.atsScore !== null ? ` · ATS ${v.atsScore}` : ""}
                    </option>
                  ))}
                <option value="">Don&apos;t attach a resume</option>
              </select>
            ) : null}
            {resumeBlocked ? (
              <p className="text-meta text-warning">
                {version!.unverified} point{version!.unverified === 1 ? "" : "s"} need your approval first.{" "}
                <a href={`${APP_URL}/tailor/${version!.id}`} target="_blank" rel="noreferrer" className="underline">
                  Review in Raasta
                </a>
              </p>
            ) : null}
            {tailoring ? (
              <div className="flex flex-col gap-1" role="status">
                <div className="h-1.5 overflow-hidden rounded-chip bg-muted">
                  <div className="h-full bg-primary transition-all" style={{ width: `${tailoring.progress}%` }} />
                </div>
                <p className="text-meta text-muted-foreground">{tailoring.message || "Tailoring…"}</p>
              </div>
            ) : !match.versions.some((v) => v.status === "ready") ? (
              <div className="flex flex-col gap-2 rounded-card border border-border bg-card p-4">
                <p className="text-meta text-muted-foreground">No tailored resume for this job yet.</p>
                <Button variant="secondary" size="sm" className="self-start" onClick={() => void tailor()}>
                  <Sparkles className="stroke-[1.5]" /> Tailor now
                </Button>
              </div>
            ) : null}
            {!resumeField ? <p className="text-meta text-muted-foreground">This form has no resume upload.</p> : null}
            {hasCoverInput ? (
              <p className="text-meta text-muted-foreground">
                {match.coverLetter?.ready ? (
                  "Your cover letter for this job will be attached too."
                ) : match.coverLetter ? (
                  <>Your cover letter has lines to check first. <a href={`${APP_URL}/jobs/${match.job.id}/apply`} target="_blank" rel="noreferrer" className="underline">Open it in Raasta</a></>
                ) : (
                  <>This form takes a cover letter. <a href={`${APP_URL}/jobs/${match.job.id}/apply`} target="_blank" rel="noreferrer" className="underline">Write one in Raasta</a></>
                )}
              </p>
            ) : null}
          </section>

          {details.length ? (
            <section className="flex flex-col gap-3" aria-label="Your details">
              <h2 className="text-meta font-medium">Your details</h2>
              {details.map((r) => (
                <div key={r.field.id} className="flex flex-col gap-1">
                  <label htmlFor={`v-${r.field.id}`} className="text-meta text-muted-foreground">
                    {KIND_LABEL[r.field.kind] ?? r.field.label}
                  </label>
                  <Input id={`v-${r.field.id}`} className="h-9" value={r.value} onChange={(e) => setValue(r.field.id, e.target.value)} />
                </div>
              ))}
            </section>
          ) : null}

          {questions.length ? (
            <section className="flex flex-col gap-4" aria-label="Questions">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-meta font-medium">Questions</h2>
                {openRows.length ? (
                  <Button variant="ghost" size="sm" onClick={() => void draft()} disabled={drafting}>
                    <Sparkles className="stroke-[1.5]" /> {drafting ? "Drafting…" : "Draft answers"}
                  </Button>
                ) : null}
              </div>
              {questions
                .filter((r) => r.plan.source !== "sensitive")
                .map((r) => (
                  <QuestionRow key={r.field.id} row={r} onChange={(v) => setValue(r.field.id, v)} />
                ))}
              {sensitive.length ? (
                <div className="flex gap-2 rounded-card border border-border bg-card p-3" role="note">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 stroke-[1.5] text-muted-foreground" aria-hidden />
                  <p className="text-meta text-muted-foreground">
                    <span className="text-foreground">{sensitive.map((r) => r.field.label).join(", ")}</span>: answer these yourself on the page. Raasta never fills diversity, disability, veteran or legal questions.
                  </p>
                </div>
              ) : null}
            </section>
          ) : null}

          <footer className="fixed inset-x-0 bottom-0 flex flex-col gap-2 border-t border-border bg-background p-4">
            {notice ? (
              <p role="status" className={notice.tone === "positive" ? "text-meta text-primary" : "text-meta text-warning"}>
                {notice.text}
              </p>
            ) : null}
            <Button variant="primary" onClick={() => void fill()} disabled={filling || Boolean(tailoring)}>
              {filling ? "Filling…" : "Fill the form"}
            </Button>
            <p className="flex items-center gap-1.5 text-meta text-muted-foreground">
              <ShieldCheck className="size-3.5 shrink-0 stroke-[1.5]" aria-hidden /> Raasta never clicks Submit. Check the page, then submit it yourself.
            </p>
          </footer>
        </div>
      ) : null}
    </Shell>
  );
}

function QuestionRow({ row, onChange }: { row: Row; onChange: (v: string) => void }) {
  const { field, plan, answer } = row;
  const id = `v-${field.id}`;
  const note =
    plan.source === "standard"
        ? row.value
          ? "From your standard answers."
          : "Not added yet. Add it to your standard answers in Raasta."
        : answer?.status === "check"
          ? `Check this: ${answer.reasons.join(" ")}`
          : answer?.status === "ok"
            ? "Drafted from your vault. Edit it if you like."
            : answer?.status === "missing"
              ? answer.reasons.join(" ")
              : plan.source === "unknown"
                ? "Answer this one on the page."
                : "";
  const editable = plan.source === "open" || plan.source === "standard";
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-meta">
        {field.label}
      </label>
      {editable ? (
        field.control === "textarea" || plan.source === "open" ? (
          <Textarea id={id} className="min-h-16 text-meta" value={row.value} onChange={(e) => onChange(e.target.value)} />
        ) : (
          <Input id={id} className="h-9" value={row.value} onChange={(e) => onChange(e.target.value)} />
        )
      ) : null}
      {note ? <p className={answer?.status === "check" ? "text-meta text-warning" : "text-meta text-muted-foreground"}>{note}</p> : null}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen flex-col gap-5 p-4">
      <div className="flex items-center justify-between">
        <span className="font-serif text-body font-medium">Raasta</span>
        <a href={`${APP_URL}/applications`} target="_blank" rel="noreferrer" className={buttonVariants({ variant: "link", size: "sm" })}>
          Tracker <ExternalLink className="stroke-[1.5]" />
        </a>
      </div>
      {children}
    </main>
  );
}

mount(<SidePanel />);
