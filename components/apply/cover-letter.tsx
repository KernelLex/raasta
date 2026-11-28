"use client";

import { Download, PenLine, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveLetterAction } from "@/app/(app)/jobs/[id]/apply/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Input, Textarea } from "@/components/ui/field";
import { coverLetterText, letterReady, LIMITS, wordCount, type CoverLetterDoc, type Tone } from "@/lib/letters/core";
import { cn } from "@/lib/utils";
import { LetterIssues, TonePicker, useLetterTask } from "./letter-common";

/** Cover letter (BUILD.md §14/E1): write, edit, check, download. ≤ 250 words, facts from your vault only. */
export function CoverLetter({ jobId, doc }: { jobId: string; doc: { id: string; content: CoverLetterDoc } | null }) {
  const router = useRouter();
  const [tone, setTone] = useState<Tone>(doc?.content.tone ?? "warm");
  const [greeting, setGreeting] = useState(doc?.content.greeting ?? "");
  const [body, setBody] = useState(doc?.content.paragraphs.join("\n\n") ?? "");
  const [signOff, setSignOff] = useState(doc?.content.sign_off ?? "");
  const [saving, start] = useTransition();
  const writer = useLetterTask(jobId);

  if (writer.progress) return writer.progress;

  if (!doc) {
    return (
      <Card className="flex flex-col gap-4">
        <p className="text-body text-muted-foreground">A short letter (under {LIMITS.coverWords} words) built only from your resume. You can edit every word.</p>
        <TonePicker value={tone} onChange={setTone} />
        <Button variant="secondary" className="self-start" onClick={() => writer.run("cover_letter", tone)} disabled={writer.pending}>
          <PenLine /> Write my cover letter
        </Button>
        {writer.error ? <p className="text-meta text-destructive">{writer.error}</p> : null}
      </Card>
    );
  }

  const paragraphs = body.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const words = wordCount(paragraphs.join(" "));
  const dirty = greeting !== doc.content.greeting || signOff !== doc.content.sign_off || paragraphs.join("\n\n") !== doc.content.paragraphs.join("\n\n");
  const ready = letterReady(doc.content) && !dirty;

  const save = () =>
    start(async () => {
      const res = await saveLetterAction(doc.id, { greeting, paragraphs, sign_off: signOff });
      if (!res.ok) {
        toast(res.error);
        return;
      }
      toast("Saved.");
      router.refresh();
    });

  return (
    <Card className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        <label className="sr-only" htmlFor="cl-greeting">Greeting</label>
        <Input id="cl-greeting" className="h-9" value={greeting} onChange={(e) => setGreeting(e.target.value)} />
        <label className="sr-only" htmlFor="cl-body">Cover letter</label>
        <Textarea id="cl-body" className="min-h-64 leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
        <label className="sr-only" htmlFor="cl-signoff">Sign-off</label>
        <Input id="cl-signoff" className="h-9 max-w-60" value={signOff} onChange={(e) => setSignOff(e.target.value)} />
        <p className={cn("text-meta tabular-nums", words > LIMITS.coverWords ? "text-destructive" : "text-muted-foreground")}>
          {words} / {LIMITS.coverWords} words
        </p>
      </div>
      <LetterIssues docId={doc.id} issues={doc.content.issues} approved={doc.content.approved} />
      <div className="flex flex-wrap items-center gap-2">
        {dirty ? (
          <Button variant="secondary" onClick={save} disabled={saving || words > LIMITS.coverWords}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        ) : null}
        {ready ? (
          <>
            <a href={`/api/render/letter/${doc.id}/pdf`} className={buttonVariants({ variant: "secondary" })}>
              <Download /> PDF
            </a>
            <a href={`/api/render/letter/${doc.id}/docx`} className={buttonVariants({ variant: "ghost" })}>
              Word
            </a>
          </>
        ) : null}
        <CopyButton text={coverLetterText(doc.content)} label="Copy text" />
      </div>
      <details className="text-meta text-muted-foreground">
        <summary className="cursor-pointer select-none">Write it again</summary>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <TonePicker value={tone} onChange={setTone} />
          <Button size="sm" variant="ghost" onClick={() => writer.run("cover_letter", tone)} disabled={writer.pending}>
            <RefreshCw /> Rewrite
          </Button>
        </div>
        {writer.error ? <p className="mt-2 text-destructive">{writer.error}</p> : null}
      </details>
    </Card>
  );
}
