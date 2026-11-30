"use client";

import { Pencil } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveDefaultsAction } from "@/app/(app)/jobs/[id]/apply/actions";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input } from "@/components/ui/field";
import { STANDARD_QUESTIONS, type ApplicationDefaults } from "@/lib/applications/questions";

type Row = { key: string; question: string; answer: string | null; hint: string };

/** Your standard answers: typed once by you, copied into forms. Never written by AI (BUILD.md §12.1). */
export function StandardAnswers({ rows, defaults }: { rows: Row[]; defaults: ApplicationDefaults }) {
  const [editing, setEditing] = useState(rows.filter((r) => STANDARD_QUESTIONS.some((q) => q.key === r.key)).every((r) => !r.answer));
  const [values, setValues] = useState(defaults);
  const [current, setCurrent] = useState(rows);
  const [pending, start] = useTransition();

  const save = () =>
    start(async () => {
      const res = await saveDefaultsAction(values);
      if (!res.ok) {
        toast(res.error);
        return;
      }
      setCurrent((rs) => rs.map((r) => (r.key in res.defaults ? { ...r, answer: res.defaults[r.key as keyof ApplicationDefaults] || null } : r)));
      setEditing(false);
      toast("Saved. These answers are reused for every application.");
    });

  if (editing) {
    return (
      <div className="flex flex-col gap-4 rounded-card border border-border bg-card p-5">
        <p className="text-meta text-muted-foreground">Type these once, in your own words. We reuse them for every application and never write them for you.</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {STANDARD_QUESTIONS.map((q) => (
            <Field key={q.key} id={`def-${q.key}`} label={q.question} hint={q.hint}>
              <Input id={`def-${q.key}`} value={values[q.key]} onChange={(e) => setValues((v) => ({ ...v, [q.key]: e.target.value }))} />
            </Field>
          ))}
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={save} disabled={pending}>{pending ? "Saving…" : "Save answers"}</Button>
          <Button variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
        {current.map((r) => (
          <li key={r.key} className="flex items-start justify-between gap-4 px-5 py-3">
            <div className="min-w-0">
              <p className="text-meta text-muted-foreground">{r.question}</p>
              <p className="whitespace-pre-wrap text-body">{r.answer ?? <span className="text-muted-foreground">Not added yet</span>}</p>
            </div>
            {r.answer ? <CopyButton text={r.answer} /> : null}
          </li>
        ))}
      </ul>
      <Button variant="ghost" size="sm" className="self-start" onClick={() => setEditing(true)}>
        <Pencil /> Edit your standard answers
      </Button>
    </div>
  );
}
