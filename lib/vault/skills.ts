import { canonicalSkill, findSkillsInText, skillKey } from "@/lib/skills/canonical";
import type { VaultDraft } from "./draft";

export type VaultSkills = {
  /** On the skills list or a project's tech list. */
  listed: string[];
  /** Everything the vault shows: the lists plus every skill named in experience, project, education, certification and achievement text. */
  shown: string[];
  /** Shown but not listed: real experience the skills list doesn't name yet. Tailoring brings these forward ("reframe"). */
  reframe: string[];
};

/**
 * The one answer to "which skills does this person have?" (matching, "you have it" in insights, ATS coverage, the
 * tailoring prompt). A skill named in a bullet ("Built REST APIs with Spring Boot") counts: the person has done it,
 * even if the skills list leaves it out. Provenance accepts the same evidence (lib/resume/provenance.ts).
 */
export function vaultSkills(d: VaultDraft): VaultSkills {
  const canon = (n: string) => canonicalSkill(n) ?? n.trim();
  const listed = new Map<string, string>();
  for (const n of [...d.skills.map((s) => s.name), ...d.projects.flatMap((p) => p.tech)]) {
    const name = canon(n);
    if (name) listed.set(skillKey(name), name);
  }
  const text = [
    d.basics.headline,
    d.basics.summary,
    ...[...d.experiences, ...d.projects].flatMap((x) => [x.description, ...x.bullets.map((b) => b.text)]),
    ...d.education.map((e) => `${e.degree} ${e.field} ${e.details}`),
    ...d.certifications.map((c) => c.name),
    ...d.achievements.map((a) => a.text),
  ].join("\n");
  const shown = new Map(listed);
  const reframe: string[] = [];
  for (const name of findSkillsInText(text)) {
    const k = skillKey(name);
    if (shown.has(k)) continue;
    shown.set(k, name);
    reframe.push(name);
  }
  return { listed: [...listed.values()], shown: [...shown.values()], reframe };
}
