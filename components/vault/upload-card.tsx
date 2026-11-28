"use client";

import { FileUp } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { startResumeParse } from "@/app/(app)/vault/actions";
import { TaskProgress, type TaskSnapshot } from "@/components/app/task-progress";
import { Button } from "@/components/ui/button";
import { DOCX_MIME, MAX_UPLOAD_BYTES, PDF_MIME } from "@/lib/resume/constants";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

/** Drop or pick a PDF/DOCX → private Storage → parse pipeline with live progress → review screen. */
export function UploadCard({ userId }: { userId: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<{ uploadId: string; task: TaskSnapshot } | null>(null);

  const onDone = useCallback(() => {
    if (job) router.push(`/onboarding/review/${job.uploadId}`);
  }, [job, router]);

  async function handle(file: File | undefined) {
    if (!file) return;
    setError(null);
    const mime = file.type || (file.name.toLowerCase().endsWith(".docx") ? DOCX_MIME : file.name.toLowerCase().endsWith(".pdf") ? PDF_MIME : "");
    if (mime !== PDF_MIME && mime !== DOCX_MIME) return setError("Use a PDF or Word (.docx) file.");
    if (file.size > MAX_UPLOAD_BYTES) return setError("That file is over 5 MB. Try a smaller one.");

    setBusy(true);
    try {
      const ext = mime === PDF_MIME ? "pdf" : "docx";
      const path = `${userId}/${crypto.randomUUID()}.${ext}`;
      const supabase = createClient();
      // Some browsers give .docx files an empty type; Storage checks the type, so set it explicitly.
      const typed = new File([file], file.name, { type: mime });
      const { error: uploadError } = await supabase.storage.from("uploads").upload(path, typed, { contentType: mime });
      if (uploadError) throw new Error("upload");
      const res = await startResumeParse({ path, fileName: file.name, mime, size: file.size });
      if (!res.ok) return setError(res.error);
      setJob({ uploadId: res.uploadId, task: res.task });
    } catch {
      setError("The upload didn't go through. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (job) {
    return (
      <div className="rounded-card border border-border bg-card p-6">
        <p className="mb-4 text-body font-medium">Reading your resume</p>
        <TaskProgress initial={job.task} onDone={onDone} onRetry={() => setJob(null)} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          void handle(e.dataTransfer.files[0]);
        }}
        className={cn(
          "flex flex-col items-center gap-4 rounded-card border border-dashed border-border bg-card px-6 py-12 text-center transition-colors",
          dragging && "border-primary bg-muted",
        )}
      >
        <FileUp className="size-7 stroke-[1.5] text-muted-foreground" aria-hidden />
        <div>
          <p className="text-body font-medium">Drop your resume here</p>
          <p className="text-meta text-muted-foreground">PDF or Word (.docx), up to 5 MB</p>
        </div>
        <Button variant="primary" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? "Uploading…" : "Choose a file"}
        </Button>
        <input
          ref={input}
          type="file"
          accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="sr-only"
          aria-label="Resume file"
          onChange={(e) => void handle(e.target.files?.[0])}
        />
      </div>
      {error ? <p className="text-meta text-destructive" role="alert">{error}</p> : null}
    </div>
  );
}
