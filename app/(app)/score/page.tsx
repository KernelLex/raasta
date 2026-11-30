import { ArrowRight, Clock } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Score } from "@/components/app/score";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { requireUser } from "@/lib/auth/roles";
import { loadResumeScore } from "@/lib/scoring/load";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Resume score" };

const FIX_LINK = { parseability: "/vault", completeness: "/vault", writing: "/vault#experience", relevance: "/vault#skills" } as const;

export default async function ScorePage() {
  const user = await requireUser();
  const { score, empty, prefsSaved } = await loadResumeScore(await createClient(), user.id);
  if (empty) redirect("/onboarding");

  return (
    <div className="flex flex-col gap-10">
      <PageHeader title="Resume score" description="Our estimate. Real hiring systems vary." />

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-2 lg:items-start">
      <Card className="flex flex-col gap-6">
        <Score value={score.total} label="Overall" size={112} />
        <div className="flex flex-col gap-5">
          {score.parts.map((p) => (
            <div key={p.key} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-4">
                <p className="text-body font-medium">{p.label}</p>
                <p className="text-meta text-muted-foreground tabular-nums">
                  {p.pending && p.lines.length === 0 ? "Pending" : `${Math.round(p.earned)} / ${p.max}`}
                </p>
              </div>
              <Progress value={(100 * p.earned) / p.max} label={p.label} />
              {p.pending ? (
                <p className="flex items-center gap-1.5 text-meta text-muted-foreground">
                  <Clock className="size-3.5 stroke-[1.5]" aria-hidden />
                  {p.pending}
                  {p.key === "relevance" && !prefsSaved ? (
                    <Link href="/settings#preferences" className="text-primary hover:underline">
                      Set preferences
                    </Link>
                  ) : null}
                </p>
              ) : null}
              {p.lines.length > 1 ? (
                <ul className="flex flex-col gap-1">
                  {p.lines.map((l) => (
                    <li key={l.label} className="flex justify-between text-meta text-muted-foreground">
                      <span>{l.label}</span>
                      <span className="tabular-nums">
                        {Math.round(l.earned * 10) / 10} / {l.max}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ))}
        </div>
      </Card>

      <section className="flex flex-col gap-4">
        <h2 className="text-section font-medium">What to fix</h2>
        {score.fixes.length === 0 ? (
          <p className="text-body text-muted-foreground">Nothing to fix right now.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border rounded-card border border-border bg-card">
            {score.fixes.map((f, i) => (
              <li key={`${f.part}-${i}`}>
                <Link href={FIX_LINK[f.part]} className="flex items-center justify-between gap-4 px-5 py-3.5 transition-colors hover:bg-muted">
                  <span className="text-body">{f.message}</span>
                  <span className="flex shrink-0 items-center gap-3 text-meta text-primary tabular-nums">
                    +{Math.round(f.points * 10) / 10}
                    <ArrowRight className="size-4 stroke-[1.5] text-muted-foreground" aria-hidden />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      </div>
    </div>
  );
}
