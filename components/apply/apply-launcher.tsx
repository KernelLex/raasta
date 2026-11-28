"use client";

import { ExternalLink } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { logApplicationAction } from "@/app/(app)/jobs/[id]/apply/actions";
import { Button } from "@/components/ui/button";

/** Open the real apply page in a new tab, then ask "Did you apply?" (BUILD.md §12.1). You always click Submit yourself. */
export function ApplyLauncher({ jobId, versionId, applyUrl, alreadyApplied }: { jobId: string; versionId: string | null; applyUrl: string | null; alreadyApplied: boolean }) {
  const [asking, setAsking] = useState(false);
  const [done, setDone] = useState<"applied" | "later" | null>(alreadyApplied ? "applied" : null);
  const [pending, start] = useTransition();

  const answer = (applied: boolean) =>
    start(async () => {
      await logApplicationAction({ jobId, versionId, applied });
      setDone(applied ? "applied" : "later");
      setAsking(false);
    });

  if (done === "applied") {
    return (
      <p className="text-body">
        Logged as applied. <Link href="/applications" className="text-primary hover:underline">See your tracker</Link>
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {applyUrl ? (
        <a
          href={applyUrl}
          target="_blank"
          rel="noreferrer"
          onClick={() => setTimeout(() => setAsking(true), 600)}
          className="inline-flex h-10 items-center gap-2 self-start rounded-control bg-primary px-4 text-body font-medium text-primary-foreground hover:bg-primary/90"
        >
          Open the application page <ExternalLink className="size-4" aria-hidden />
        </a>
      ) : (
        <p className="text-body text-muted-foreground">This job has no application link. Apply the way the posting says, then log it here.</p>
      )}
      {asking || !applyUrl || done === "later" ? (
        <div className="flex flex-col gap-3 rounded-card border border-border bg-card p-5" role="dialog" aria-label="Did you apply?">
          <p className="text-body font-medium">{done === "later" ? "Saved as preparing. Did you apply in the end?" : "Did you submit your application?"}</p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => answer(true)} disabled={pending}>Yes, I applied</Button>
            {done !== "later" ? <Button variant="ghost" onClick={() => answer(false)} disabled={pending}>Not yet</Button> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
