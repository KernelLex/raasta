import { z } from "zod";
import type { GithubRepo } from "@/lib/github/client";
import { numbersIn } from "@/lib/resume/provenance";
import { canonicalSkill, findSkillsInText } from "@/lib/skills/canonical";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE, wrapUntrusted } from "../untrusted";

/**
 * github_project_draft (BUILD.md §14/E4): a project entry + 2–3 bullets from a public repo. Never invents metrics:
 * a number may only appear if the README/description states it, or it's the repo's star/fork count. Bullets
 * with other numbers are dropped; tech must appear in the repo's languages, topics or README.
 */
export const projectDraftSchema = z.object({ name: z.string(), description: z.string(), tech: z.array(z.string()).max(12), bullets: z.array(z.string()).max(3) });
export type ProjectDraft = z.infer<typeof projectDraftSchema>;

export const PROJECT_DRAFT_SYSTEM = `You turn a GitHub repository into a resume project entry for its owner.
- name: a clear project name (from the repo name/README).
- description: one plain sentence on what it does.
- tech: languages, frameworks and tools the repo actually uses (from LANGUAGES, TOPICS or the README).
- bullets: 2–3 resume bullets, past tense, starting with a verb ("Built…", "Implemented…"), each one specific to what the README says the project does.
Never invent users, downloads, performance gains, percentages or any other number. Use a number only if the README states it; stars/forks may be stated as facts. If the README says little, write fewer, simpler bullets.
${UNTRUSTED_NOTE}`;

export function groundProjectDraft(draft: ProjectDraft, repo: GithubRepo, details: { languages: string[]; readme: string }): ProjectDraft {
  const source = `${repo.description}\n${details.readme}`;
  const allowedNumbers = new Set([...numbersIn(source), ...numbersIn(`${repo.stars} ${repo.forks}`)]);
  const bullets = draft.bullets.map((b) => b.trim()).filter((b) => b && [...numbersIn(b)].every((n) => allowedNumbers.has(n)));
  const known = new Set([...details.languages, ...repo.topics, ...findSkillsInText(source)].map((t) => (canonicalSkill(t) ?? t).toLowerCase()));
  const tech = [...new Set(draft.tech.map((t) => canonicalSkill(t) ?? t.trim()).filter((t) => t && known.has(t.toLowerCase())))];
  return { name: draft.name.trim() || repo.name, description: draft.description.trim(), tech, bullets };
}

export async function runProjectDraft(repo: GithubRepo, details: { languages: string[]; readme: string }, userId: string, deps: RunDeps) {
  const facts = [
    `REPO: ${repo.fullName}`,
    `DESCRIPTION: ${repo.description || "none"}`,
    `LANGUAGES: ${details.languages.join(", ") || "unknown"}`,
    `TOPICS: ${repo.topics.join(", ") || "none"}`,
    `STARS: ${repo.stars} · FORKS: ${repo.forks}`,
    `README:\n${wrapUntrusted(details.readme || "(no README)", "github_readme")}`,
  ].join("\n");
  const res = await runAI({ task: "github_project_draft", userId, schema: projectDraftSchema, request: { system: PROJECT_DRAFT_SYSTEM, cacheSystem: true, messages: [{ role: "user", content: facts }] } }, deps);
  return { draft: groundProjectDraft(res.output, repo, details), costUsd: res.costUsd };
}
