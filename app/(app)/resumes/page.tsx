import { FileText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { requireUser } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/format/date";

export const metadata: Metadata = { title: "Resumes" };

const selectCls = "h-9 max-w-64 rounded-control border border-input bg-card px-2.5 text-meta";

export default async function ResumesPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("resume_versions")
    .select("id, title, template, ats_score, score_before, status, created_at, parent_id")
    .eq("user_id", user.id)
    .eq("kind", "tailored")
    .order("created_at", { ascending: false })
    .limit(100);
  const versions = data ?? [];
  const ready = versions.filter((v) => v.status === "ready");

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Resumes" description="Every tailored resume you've made, each linked to its job." />
      {versions.length === 0 ? (
        <EmptyState icon={<FileText />} title="Your tailored resumes will live here. Open a job and choose “Tailor my resume”." action={<Link href="/jobs" className="text-body text-primary hover:underline">Browse jobs</Link>} />
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2 2xl:grid-cols-3">
            {versions.map((v) => (
              <li key={v.id}>
                <Link href={`/tailor/${v.id}`} className="flex items-center justify-between gap-4 rounded-card border border-border bg-card px-5 py-4 transition-colors hover:bg-muted">
                  <div className="min-w-0">
                    <p className="truncate text-body font-medium">{v.title}</p>
                    <p className="text-meta text-muted-foreground">
                      {formatDate(v.created_at, { day: "numeric", month: "short", year: "numeric" })} · {v.template}
                      {v.parent_id ? " · copy" : ""}
                    </p>
                  </div>
                  {v.status === "ready" && v.ats_score !== null ? (
                    <span className="shrink-0 text-meta tabular-nums text-muted-foreground">
                      ATS {v.score_before ?? "–"} → <span className="font-medium text-primary">{v.ats_score}</span>
                    </span>
                  ) : (
                    <Chip>{v.status === "generating" ? "Making…" : "Didn't finish"}</Chip>
                  )}
                </Link>
              </li>
            ))}
          </ul>

          {ready.length >= 2 ? (
            <form action="/resumes/compare" className="flex flex-col gap-3 rounded-card border border-border bg-card p-5">
              <p className="text-body font-medium">Compare two versions</p>
              <div className="flex flex-wrap items-center gap-2">
                <select name="a" aria-label="First version" defaultValue={ready[1].id} className={selectCls}>
                  {ready.map((v) => (
                    <option key={v.id} value={v.id}>{v.title}</option>
                  ))}
                </select>
                <span className="text-meta text-muted-foreground">with</span>
                <select name="b" aria-label="Second version" defaultValue={ready[0].id} className={selectCls}>
                  {ready.map((v) => (
                    <option key={v.id} value={v.id}>{v.title}</option>
                  ))}
                </select>
                <Button type="submit" size="sm" variant="secondary">Compare</Button>
              </div>
            </form>
          ) : null}
        </>
      )}
    </div>
  );
}
