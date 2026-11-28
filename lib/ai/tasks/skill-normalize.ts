import { z } from "zod";
import type { RunDeps } from "../run";
import { runAI } from "../run";

/**
 * skill_normalize (BUILD.md §8.1, §9.3): maps skill names our alias list doesn't know to a canonical name.
 * Only runs for leftovers after the deterministic alias pass, so it stays cheap (Haiku).
 */
export const skillNormalizeSchema = z.object({
  skills: z.array(
    z.object({
      raw: z.string(),
      /** An existing canonical name, or the standard spelling of a new skill. */
      canonical: z.string(),
      /** false for things that aren't skills (e.g. "hardworking", "B.Tech"). */
      is_skill: z.boolean(),
      category: z.string(),
    }),
  ),
});

export const SKILL_NORMALIZE_SYSTEM = `You map raw skill names from resumes to canonical skill names.
- If a raw name means the same thing as one of the KNOWN names, return that known name exactly.
- Otherwise return the standard, commonly used spelling of the skill (e.g. "Postgre" → "PostgreSQL", "nodejs" → "Node.js").
- Set is_skill false for things that are not skills, tools, languages or technologies (personality traits, degrees, job titles).
- category: one short word such as language, frontend, backend, database, cloud, devops, data, tools, design, testing, business, soft, engineering.
Return one entry per raw name, in the same order.`;

export function runSkillNormalize(raw: string[], known: string[], userId: string | null, deps: RunDeps) {
  return runAI(
    {
      task: "skill_normalize",
      userId,
      schema: skillNormalizeSchema,
      request: {
        system: SKILL_NORMALIZE_SYSTEM,
        cacheSystem: true,
        messages: [{ role: "user", content: `KNOWN: ${known.join(", ")}\n\nRAW: ${JSON.stringify(raw)}` }],
      },
    },
    deps,
  );
}
