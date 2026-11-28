import { z } from "zod";
import type { RunDeps } from "../run";
import { runAI } from "../run";

/**
 * learning_roadmap (BUILD.md §13): the top skill gaps by demand, each with why it matters, a time estimate and
 * 2–3 FREE resources found by web search. Every link must come from the search results (others are dropped).
 * The search sees only skill names, the role and the country: no user data.
 */
export const roadmapSchema = z.object({
  items: z
    .array(
      z.object({
        skill: z.string(),
        why: z.string(),
        time_estimate: z.string(),
        resources: z.array(z.object({ title: z.string(), url: z.string(), kind: z.enum(["docs", "course", "tutorial", "video", "practice"]) })).max(3),
      }),
    )
    .max(5),
});
export type Roadmap = z.infer<typeof roadmapSchema>;

export const ROADMAP_SYSTEM = `You make a short learning plan for a job seeker in India who is missing some in-demand skills.
For EACH skill given:
- why: one sentence on why employers for this role want it, using the demand numbers given.
- time_estimate: a realistic time to job-ready basics for a beginner studying part-time (e.g. "2–3 weeks, ~6 hrs/week").
- resources: 2–3 FREE resources found with web search: official documentation or official tutorials first, then free courses (freeCodeCamp, MDN, Kaggle Learn, NPTEL/SWAYAM, Microsoft Learn, Google Cloud Skills Boost free labs, official YouTube channels), then free practice sites. No paid courses, no paywalled or "free trial" content.
Every url MUST be a page from your search results. Never invent or guess a URL. If you find nothing free and good, return fewer resources.`;

const norm = (u: string) => u.replace(/#.*$/, "").replace(/\/+$/, "").replace(/^http:/, "https:").toLowerCase();

/** Only links that came back from web search survive. */
export function groundRoadmap(r: Roadmap, sources: { url: string }[]): Roadmap {
  const allowed = new Set(sources.map((s) => norm(s.url)));
  return { items: r.items.map((i) => ({ ...i, resources: i.resources.filter((x) => allowed.has(norm(x.url))) })) };
}

export type RoadmapGap = { skill: string; share: number; jobs: number };

export async function runLearningRoadmap(input: { role: string; country: string; gaps: RoadmapGap[] }, userId: string, deps: RunDeps) {
  const lines = input.gaps.map((g) => `- ${g.skill}: asked for in ${Math.round(g.share * 100)}% of ${input.role} jobs (${g.jobs} recent posts)`);
  const res = await runAI(
    {
      task: "learning_roadmap",
      userId,
      schema: roadmapSchema,
      request: {
        system: ROADMAP_SYSTEM,
        country: input.country,
        messages: [{ role: "user", content: `Role: ${input.role}\nCountry: ${input.country}\nSkills to learn, most in demand first:\n${lines.join("\n")}` }],
      },
    },
    deps,
  );
  return { roadmap: groundRoadmap(res.output, res.sources), costUsd: res.costUsd, sources: res.sources };
}
