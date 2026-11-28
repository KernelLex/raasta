import { BookOpen, ExternalLink } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Chip } from "@/components/ui/chip";
import type { Roadmap } from "@/lib/ai/tasks/learning-roadmap";

export type RoadmapDoc = { version: 1; role: string; country: string; gaps: { skill: string; share: number; jobs: number }[]; roadmap: Roadmap };

export const hostOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return u;
  }
};

const KIND: Record<string, string> = { docs: "Docs", course: "Free course", tutorial: "Tutorial", video: "Video", practice: "Practice" };

/** Gap → learning roadmap: every link here came back from web search (BUILD.md §13). */
export function RoadmapList({ doc }: { doc: RoadmapDoc }) {
  const share = new Map(doc.gaps.map((g) => [g.skill, g.share]));
  return (
    <ol className="flex flex-col gap-4">
      {doc.roadmap.items.map((item, i) => (
        <Card key={item.skill} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lead font-medium">
              <span className="mr-2 text-muted-foreground tabular-nums">{i + 1}</span>
              {item.skill}
            </h3>
            <Chip>{item.time_estimate}</Chip>
          </div>
          <p className="text-body text-muted-foreground">
            {item.why}
            {share.has(item.skill) ? ` Asked for in ${Math.round(share.get(item.skill)! * 100)}% of recent jobs.` : ""}
          </p>
          {item.resources.length ? (
            <ul className="flex flex-col gap-1.5">
              {item.resources.map((r) => (
                <li key={r.url}>
                  <a href={r.url} target="_blank" rel="noreferrer" className="inline-flex items-baseline gap-1.5 text-body text-primary hover:underline">
                    <ExternalLink className="size-3.5 shrink-0 self-center stroke-[1.5]" aria-hidden />
                    {r.title}
                    <span className="text-meta text-muted-foreground">
                      {KIND[r.kind]} · {hostOf(r.url)}
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p className="inline-flex items-center gap-1.5 text-meta text-muted-foreground">
              <BookOpen className="size-3.5 stroke-[1.5]" aria-hidden /> No free resource we could verify yet.
            </p>
          )}
        </Card>
      ))}
    </ol>
  );
}
