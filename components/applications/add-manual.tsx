"use client";

import { Plus } from "lucide-react";
import { useState, useTransition } from "react";
import { addManualApplication } from "@/app/(app)/applications/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";

/** "Add manually" for jobs applied to elsewhere (BUILD.md §12.2). */
export function AddManual() {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState({ company: "", role: "", job_url: "" });
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!open) {
    return (
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <Plus /> Add manually
      </Button>
    );
  }
  return (
    <div className="flex w-full flex-col gap-3 rounded-card border border-border bg-card p-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Field id="m-company" label="Company"><Input id="m-company" value={v.company} onChange={(e) => setV({ ...v, company: e.target.value })} /></Field>
        <Field id="m-role" label="Role"><Input id="m-role" value={v.role} onChange={(e) => setV({ ...v, role: e.target.value })} /></Field>
        <Field id="m-url" label="Link (optional)"><Input id="m-url" value={v.job_url} onChange={(e) => setV({ ...v, job_url: e.target.value })} /></Field>
      </div>
      {error ? <p className="text-meta text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await addManualApplication({ ...v, status: "applied" });
              if (!r.ok) return setError(r.error);
              setV({ company: "", role: "", job_url: "" });
              setOpen(false);
            })
          }
        >
          Add as applied
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
      </div>
    </div>
  );
}
