import { ExternalLink, Lightbulb } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/app/empty-state";
import { PageHeader } from "@/components/app/page-header";
import { CareerFitRunner } from "@/components/insights/career-fit-runner";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import type { CareerFit } from "@/lib/ai/tasks/career-fit";
import { requireUser } from "@/lib/auth/roles";
import { loadPreferences } from "@/lib/preferences/store";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Insights" };

type FitDoc = { fit: CareerFit; sources: { url: string; title: string }[]; country: string };
const LIKELIHOOD = { high: { tone: "positive", word: "Good chance" }, medium: { tone: "warning", word: "Possible" }, low: { tone: "neutral", word: "A stretch for now" } } as const;
const host = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

export default async function InsightsPage() {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ prefs, saved }, { data: doc }] = await Promise.all([
    loadPreferences(supabase, user.id),
    supabase.from("generated_docs").select("content, created_at").eq("user_id", user.id).eq("type", "career_fit").order("created_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  const fit = (doc?.content as FitDoc | null) ?? null;

  return (
    <div className="flex flex-col gap-10">
      <PageHeader title="Insights" description="Roles you can realistically go for now, based on your vault and live market research." />

      {!saved || prefs.target_titles.length === 0 ? (
        <EmptyState
          icon={<Lightbulb />}
          title="Tell us which roles you want, and we'll show where you stand."
          action={<Link href="/settings#preferences" className="text-body text-primary hover:underline">Set your preferences</Link>}
        />
      ) : (
        <section className="flex flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h2 className="text-section font-medium">Career fit</h2>
            {doc?.created_at ? (
              <p className="text-meta text-muted-foreground">Updated {new Date(doc.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</p>
            ) : null}
          </div>
          <CareerFitRunner hasResult={Boolean(fit)} />

          {fit ? (
            <>
              <div className="flex flex-col gap-4">
                {fit.fit.roles.map((r) => (
                  <Card key={r.title} className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-lead font-medium">{r.title}</h3>
                      <Chip tone={LIKELIHOOD[r.likelihood].tone}>{LIKELIHOOD[r.likelihood].word}</Chip>
                    </div>
                    <p className="text-body text-muted-foreground">{r.why}</p>
                    {r.gaps.length ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-meta text-muted-foreground">To work on:</span>
                        {r.gaps.map((g) => (
                          <Chip key={g}>{g}</Chip>
                        ))}
                      </div>
                    ) : null}
                    {r.typical_pay.text ? (
                      <p className="text-meta text-muted-foreground">
                        Typical pay: <span className="text-foreground">{r.typical_pay.text}</span>{" "}
                        <a href={r.typical_pay.source_url} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                          ({host(r.typical_pay.source_url)})
                        </a>
                      </p>
                    ) : null}
                  </Card>
                ))}
              </div>
              <p className="text-body">{fit.fit.next_step}</p>
              {fit.sources.length ? (
                <div className="flex flex-col gap-2">
                  <h3 className="text-meta font-medium text-muted-foreground">Sources</h3>
                  <ul className="flex flex-col gap-1.5">
                    {fit.sources.map((s) => (
                      <li key={s.url}>
                        <a href={s.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-meta text-primary hover:underline">
                          <ExternalLink className="size-3.5 stroke-[1.5]" aria-hidden />
                          {s.title || host(s.url)}
                        </a>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          ) : null}
        </section>
      )}
    </div>
  );
}
