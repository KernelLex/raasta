"use client";

import { RefreshCw, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveLetterAction } from "@/app/(app)/jobs/[id]/apply/actions";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyButton } from "@/components/ui/copy-button";
import { Input, Textarea } from "@/components/ui/field";
import { LIMITS, wordCount, type ColdEmailDoc, type LinkedinNoteDoc, type Tone } from "@/lib/letters/core";
import { cn } from "@/lib/utils";
import { LetterIssues, TonePicker, useLetterTask } from "./letter-common";

type Doc<T> = { id: string; content: T } | null;

/** Cold email + LinkedIn note (BUILD.md §14/E1). You send them yourself; we never contact anyone. */
export function Outreach({ jobId, email, note }: { jobId: string; email: Doc<ColdEmailDoc>; note: Doc<LinkedinNoteDoc> }) {
  const [tone, setTone] = useState<Tone>(email?.content.tone ?? "warm");
  const [limit, setLimit] = useState(note?.content.limit ?? LIMITS.noteChars);
  const writer = useLetterTask(jobId);

  if (writer.progress) return writer.progress;

  const controls = (
    <div className="flex flex-wrap items-center gap-3">
      <TonePicker value={tone} onChange={setTone} />
      <label className="flex items-center gap-2 text-meta text-muted-foreground">
        Note limit
        <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="h-8 rounded-control border border-input bg-card px-2 text-meta text-foreground">
          {[200, 300].map((n) => (
            <option key={n} value={n}>
              {n} characters
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  if (!email || !note) {
    return (
      <Card className="flex flex-col gap-4">
        <p className="text-body text-muted-foreground">A short email to a recruiter (under {LIMITS.emailWords} words) and a LinkedIn connection note, from your resume only. You send them yourself.</p>
        {controls}
        <Button variant="secondary" className="self-start" onClick={() => writer.run("outreach", tone, limit)} disabled={writer.pending}>
          <Send /> Write my messages
        </Button>
        {writer.error ? <p className="text-meta text-destructive">{writer.error}</p> : null}
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <EmailCard doc={email} />
      <NoteCard doc={note} />
      <details className="text-meta text-muted-foreground">
        <summary className="cursor-pointer select-none">Write them again</summary>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {controls}
          <Button size="sm" variant="ghost" onClick={() => writer.run("outreach", tone, limit)} disabled={writer.pending}>
            <RefreshCw /> Rewrite
          </Button>
        </div>
        {writer.error ? <p className="mt-2 text-destructive">{writer.error}</p> : null}
      </details>
    </div>
  );
}

function useSave(id: string) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const save = (edit: Parameters<typeof saveLetterAction>[1]) =>
    start(async () => {
      const res = await saveLetterAction(id, edit);
      if (!res.ok) {
        toast(res.error);
        return;
      }
      toast("Saved.");
      router.refresh();
    });
  return { save, pending };
}

function EmailCard({ doc }: { doc: { id: string; content: ColdEmailDoc } }) {
  const [subject, setSubject] = useState(doc.content.subject);
  const [body, setBody] = useState(doc.content.body);
  const { save, pending } = useSave(doc.id);
  const words = wordCount(body);
  const dirty = subject !== doc.content.subject || body !== doc.content.body;
  return (
    <Card className="flex flex-col gap-3">
      <h3 className="text-body font-medium">Email to a recruiter</h3>
      <div className="flex items-center gap-2">
        <label htmlFor="ce-subject" className="w-16 shrink-0 text-meta text-muted-foreground">Subject</label>
        <Input id="ce-subject" className="h-9" value={subject} onChange={(e) => setSubject(e.target.value)} />
        <CopyButton text={subject} />
      </div>
      <label htmlFor="ce-body" className="sr-only">Email</label>
      <Textarea id="ce-body" className="min-h-40" value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn("text-meta tabular-nums", words > LIMITS.emailWords ? "text-destructive" : "text-muted-foreground")}>
          {words} / {LIMITS.emailWords} words
        </p>
        <div className="flex gap-2">
          {dirty ? (
            <Button size="sm" variant="secondary" onClick={() => save({ subject, body })} disabled={pending || words > LIMITS.emailWords}>
              Save changes
            </Button>
          ) : null}
          <CopyButton text={body} label="Copy email" />
        </div>
      </div>
      <LetterIssues docId={doc.id} issues={doc.content.issues} approved={doc.content.approved} />
    </Card>
  );
}

function NoteCard({ doc }: { doc: { id: string; content: LinkedinNoteDoc } }) {
  const [note, setNote] = useState(doc.content.note);
  const { save, pending } = useSave(doc.id);
  const over = note.length > doc.content.limit;
  return (
    <Card className="flex flex-col gap-3">
      <h3 className="text-body font-medium">LinkedIn connection note</h3>
      <label htmlFor="li-note" className="sr-only">LinkedIn note</label>
      <Textarea id="li-note" className="min-h-24" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={cn("text-meta tabular-nums", over ? "text-destructive" : "text-muted-foreground")}>
          {note.length} / {doc.content.limit} characters
        </p>
        <div className="flex gap-2">
          {note !== doc.content.note ? (
            <Button size="sm" variant="secondary" onClick={() => save({ note })} disabled={pending || over}>
              Save changes
            </Button>
          ) : null}
          <CopyButton text={note} label="Copy note" />
        </div>
      </div>
      <LetterIssues docId={doc.id} issues={doc.content.issues} approved={doc.content.approved} />
    </Card>
  );
}
