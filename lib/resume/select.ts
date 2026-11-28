import { canonicalSkill, findSkillsInText, skillKey } from "@/lib/skills/canonical";
import type { VaultDraft } from "@/lib/vault/draft";
import type { TemplateName } from "./schema";

/**
 * Candidate selection (BUILD.md §10.3 step 2): rank vault items and bullets for one job, deterministically.
 * Relevance = 0.6 × skill overlap with must/nice + 0.4 × word overlap with the job text (D-014).
 * The user can pin or exclude items before generating.
 */
export type SelectReq = { must_have_skills?: string[]; nice_to_have_skills?: string[]; keywords?: string[]; responsibilities?: string[] };
export type Selection = {
  experiences: { id: string; maxBullets: number; bulletIds: string[]; relevance: number }[];
  projects: { id: string; maxBullets: number; bulletIds: string[]; relevance: number }[];
};

const STOP = new Set(["and", "the", "for", "with", "you", "our", "will", "are", "from", "that", "this", "your", "have", "has", "into", "using", "work", "team"]);
const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").split(" ").filter((w) => w.length > 2 && !STOP.has(w)));

export function relevanceScorer(jobTitle: string, req: SelectReq | null) {
  const must = new Set((req?.must_have_skills ?? []).map((s) => skillKey(canonicalSkill(s) ?? s)));
  const nice = new Set((req?.nice_to_have_skills ?? []).map((s) => skillKey(canonicalSkill(s) ?? s)));
  const jobWords = words([jobTitle, ...(req?.keywords ?? []), ...(req?.responsibilities ?? [])].join(" "));
  const wanted = 2 * must.size + nice.size;
  return (text: string, extraSkills: string[] = []) => {
    const skills = new Set([...findSkillsInText(text), ...extraSkills].map((s) => skillKey(canonicalSkill(s) ?? s)));
    const skillScore = wanted ? ([...skills].reduce((s, k) => s + (must.has(k) ? 2 : nice.has(k) ? 1 : 0), 0) / wanted) : 0;
    const w = words(text);
    const wordScore = jobWords.size ? [...w].filter((x) => jobWords.has(x)).length / Math.min(jobWords.size, 12) : 0;
    return 0.6 * Math.min(1, skillScore * 2) + 0.4 * Math.min(1, wordScore);
  };
}

/** How many bullets fit on one page for a template (the page-fit loop corrects any miss). */
export const BULLET_BUDGET: Record<TemplateName, number> = { classic: 15, modern: 14, compact: 19 };

export function selectCandidates(
  d: VaultDraft,
  job: { title: string; req: SelectReq | null },
  opts: { pinned?: string[]; excluded?: string[]; template?: TemplateName } = {},
): Selection {
  const score = relevanceScorer(job.title, job.req);
  const pinned = new Set(opts.pinned ?? []);
  const excluded = new Set(opts.excluded ?? []);

  const rankItem = (id: string, title: string, bullets: { id?: string; text: string }[], tech: string[] = []) => {
    const ranked = bullets.filter((b) => b.id).map((b) => ({ id: b.id!, r: score(b.text, tech) })).sort((a, b) => b.r - a.r);
    const relevance = score(`${title}\n${bullets.map((b) => b.text).join("\n")}`, tech) + (pinned.has(id) ? 1 : 0);
    return { id, bulletIds: ranked.map((b) => b.id), relevance };
  };

  // All relevant experience (every role unless excluded), most recent order kept.
  const experiences = d.experiences.filter((e) => e.id && !excluded.has(e.id)).map((e) => rankItem(e.id!, e.title, e.bullets));
  // Top 2–4 projects by relevance (pinned always in).
  const projectPool = d.projects.filter((p) => p.id && !excluded.has(p.id)).map((p) => rankItem(p.id!, p.name, p.bullets, p.tech)).sort((a, b) => b.relevance - a.relevance);
  const projectCount = Math.max(pinned.size ? [...pinned].filter((id) => projectPool.some((p) => p.id === id)).length : 0, d.experiences.length === 0 ? 4 : experiences.length >= 3 ? 2 : 3);
  const projects = projectPool.slice(0, Math.min(4, projectCount));

  // Page budget: spread bullets, more for the latest role.
  const budget = BULLET_BUDGET[opts.template ?? "classic"] - Math.max(0, experiences.length + projects.length - 4);
  const items = [...experiences.map((x, i) => ({ x, weight: i === 0 ? 5 : 3 })), ...projects.map((x) => ({ x, weight: 3 }))];
  const totalWeight = items.reduce((s, i) => s + i.weight, 0) || 1;
  const withMax = (x: (typeof items)[number]) => ({ ...x.x, maxBullets: Math.max(2, Math.min(x.x.bulletIds.length, Math.round((budget * x.weight) / totalWeight))) });

  return {
    experiences: items.filter((i) => experiences.includes(i.x)).map(withMax),
    projects: items.filter((i) => projects.includes(i.x)).map(withMax),
  };
}
