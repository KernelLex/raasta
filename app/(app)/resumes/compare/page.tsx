import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { requireUser } from "@/lib/auth/roles";
import { diffLines, lineDiff } from "@/lib/resume/diff";
import { resumeToText } from "@/lib/resume/master";
import { loadVersion } from "@/lib/resume/versions";
import { createClient } from "@/lib/supabase/server";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Compare versions" };

export default async function ComparePage({ searchParams }: { searchParams: Promise<{ a?: string; b?: string }> }) {
  const { a, b } = await searchParams;
  await requireUser();
  const supabase = await createClient();
  if (!a || !b) notFound();
  const [va, vb] = await Promise.all([loadVersion(supabase, a), loadVersion(supabase, b)]);
  if (!va?.doc || !vb?.doc) notFound();
  const ops = lineDiff(diffLines(resumeToText(va.doc, { includeContact: false })), diffLines(resumeToText(vb.doc, { includeContact: false })));
  const changes = ops.filter((o) => o.kind !== "same").length;

  return (
    <div className="mx-auto flex max-w-[760px] flex-col gap-6">
      <Link href="/resumes" className="inline-flex items-center gap-1.5 self-start text-meta text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4 stroke-[1.5]" aria-hidden /> All resumes
      </Link>
      <PageHeader title="Compare versions" description={`${va.title} (ATS ${va.atsScore ?? "–"}) → ${vb.title} (ATS ${vb.atsScore ?? "–"}) · ${changes} ${changes === 1 ? "change" : "changes"}`} />
      <div className="flex flex-col rounded-card border border-border bg-card p-5 font-sans text-meta">
        {ops.map((o, i) => (
          <p key={i} className={cn("whitespace-pre-wrap rounded-[6px] px-2 py-0.5", o.kind === "added" && "bg-primary/12 text-primary", o.kind === "removed" && "bg-destructive/10 text-destructive line-through decoration-destructive/40", o.kind === "same" && "text-muted-foreground")}>
            <span aria-hidden className="mr-2 inline-block w-3">{o.kind === "added" ? "+" : o.kind === "removed" ? "−" : ""}</span>
            <span className="sr-only">{o.kind === "added" ? "Added: " : o.kind === "removed" ? "Removed: " : ""}</span>
            {o.text}
          </p>
        ))}
      </div>
    </div>
  );
}
