"use client";

import { Download, Trash2 } from "lucide-react";
import { useState, useTransition } from "react";
import { deleteAccountAction, setEmailDigest } from "@/app/(app)/settings/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/field";

/** Daily email opt-in (BUILD.md Phase 12): off unless the user turns it on. */
export function DigestToggle({ initial }: { initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <label className="flex items-start gap-3">
      <input
        type="checkbox"
        className="mt-1 size-4 accent-[var(--primary)]"
        checked={on}
        disabled={pending}
        onChange={(e) => {
          const v = e.target.checked;
          setOn(v);
          start(() => setEmailDigest(v));
        }}
      />
      <span>
        <span className="block text-body">Email me new jobs that match me</span>
        <span className="block text-meta text-muted-foreground">One short email in the morning, only when there&apos;s something new. Every email has a one-click unsubscribe.</span>
      </span>
    </label>
  );
}

/** Export everything as a zip, or delete the account for good (BUILD.md §16). */
export function YourData({ email }: { email: string }) {
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <CardTitle>Export my data</CardTitle>
          <CardDescription className="mt-1">Your vault, resumes, applications and files, as a zip.</CardDescription>
        </div>
        <a href="/api/export" className={buttonVariants({ variant: "secondary" })}>
          <Download /> Export
        </a>
      </Card>
      <Card>
        <details>
          <summary className="cursor-pointer select-none text-body font-medium">Delete my account</summary>
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-meta text-muted-foreground">This permanently removes your vault, resumes, applications, files and extension tokens. It can&apos;t be undone. Export your data first if you want a copy.</p>
            <label className="flex flex-col gap-1.5 text-meta font-medium">
              Type {email} to confirm
              <Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" spellCheck={false} />
            </label>
            <Button
              variant="destructive"
              className="self-start"
              disabled={pending || confirm.trim().toLowerCase() !== email.toLowerCase()}
              onClick={() =>
                start(async () => {
                  setError(null);
                  const res = await deleteAccountAction(confirm);
                  if (res && !res.ok) setError(res.error);
                })
              }
            >
              <Trash2 /> {pending ? "Deleting…" : "Delete my account"}
            </Button>
            {error ? <p className="text-meta text-destructive">{error}</p> : null}
          </div>
        </details>
      </Card>
    </div>
  );
}
