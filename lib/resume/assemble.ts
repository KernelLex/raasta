import type { FixPatch, IdMap, TailorOutput } from "@/lib/ai/tasks/tailor";
import type { VaultDraft } from "@/lib/vault/draft";
import { fixedParts, groupSkills, sectionOrder } from "./master";
import type { ResumeDoc } from "./schema";
import type { Selection } from "./select";

/**
 * Builds a ResumeDoc from the model's output. Headers (company, title, dates, project names) always come
 * from the vault by id, so the model can't change them. Short ids map back to real vault ids.
 */
export function assembleDoc(out: TailorOutput, vault: VaultDraft, sel: Selection, ids: IdMap): ResumeDoc {
  let n = 0;
  const nextId = () => `b${++n}`;
  const real = (id: string) => ids.toReal.get(id) ?? id;
  const findOut = <T extends { id: string }>(list: T[], realId: string) => list.find((x) => real(x.id) === realId || x.id === realId);

  const experience = sel.experiences.flatMap((c) => {
    const e = vault.experiences.find((x) => x.id === c.id);
    if (!e) return [];
    const o = findOut(out.experience, c.id);
    // Missing from the output: fall back to the top-ranked vault bullets, word for word (always verified).
    const bullets = o?.bullets.length
      ? o.bullets.slice(0, c.maxBullets).map((b) => ({ id: nextId(), text: b.text.trim(), source_bullet_ids: b.source_bullet_ids.map(real) }))
      : c.bulletIds.slice(0, c.maxBullets).map((bid) => ({ id: nextId(), text: e.bullets.find((b) => b.id === bid)!.text, source_bullet_ids: [bid] }));
    return [{ id: e.id!, company: e.company, title: e.title, location: e.location || undefined, start: e.start || undefined, end: e.is_current ? "Present" : e.end || undefined, bullets }];
  });

  const projects = sel.projects.flatMap((c) => {
    const p = vault.projects.find((x) => x.id === c.id);
    if (!p) return [];
    const o = findOut(out.projects, c.id);
    const bullets = o?.bullets.length
      ? o.bullets.slice(0, c.maxBullets).map((b) => ({ id: nextId(), text: b.text.trim(), source_bullet_ids: b.source_bullet_ids.map(real) }))
      : c.bulletIds.slice(0, c.maxBullets).map((bid) => ({ id: nextId(), text: p.bullets.find((b) => b.id === bid)!.text, source_bullet_ids: [bid] }));
    return [{ id: p.id!, name: p.name, link: p.repo_url || p.url || undefined, tech: o?.tech.length ? o.tech : p.tech, bullets }];
  });

  const skills = out.skills.filter((g) => g.items.length).length ? out.skills.filter((g) => g.items.length) : groupSkills(vault.skills.map((s) => s.name));
  return {
    ...fixedParts(vault),
    summary: out.summary.trim() || vault.basics.summary || undefined,
    skills,
    experience,
    projects,
    section_order: sectionOrder(vault),
  };
}

/** A ResumeDoc back in the model's shape (short ids, bullet ids kept) for the trim and fix passes. */
export function docToPromptJson(doc: ResumeDoc, ids: IdMap): string {
  const s = (id: string) => ids.toShort.get(id) ?? id;
  return JSON.stringify({
    summary: doc.summary ?? "",
    skills: doc.skills,
    experience: doc.experience.map((e) => ({ id: s(e.id), bullets: e.bullets.map((b) => ({ id: b.id, text: b.text, source_bullet_ids: b.source_bullet_ids.map(s) })) })),
    projects: doc.projects.map((p) => ({ id: s(p.id), tech: p.tech, bullets: p.bullets.map((b) => ({ id: b.id, text: b.text, source_bullet_ids: b.source_bullet_ids.map(s) })) })),
  });
}

/**
 * Puts the recruiter fix pass into a doc: the bullets it rewrote (by doc bullet id) and the summary if it gave one.
 * Ids it doesn't know are ignored; everything else stays as it was. The caller re-runs checkProvenance().
 */
export function applyFixPatch(doc: ResumeDoc, patch: FixPatch, ids: IdMap): ResumeDoc {
  const real = (id: string) => ids.toReal.get(id) ?? id;
  const byId = new Map(patch.bullets.filter((b) => b.text.trim()).map((b) => [b.id, b]));
  const fix = <B extends ResumeDoc["experience"][number]["bullets"][number]>(b: B): B => {
    const p = byId.get(b.id);
    return p ? { ...b, text: p.text.trim(), source_bullet_ids: p.source_bullet_ids.length ? p.source_bullet_ids.map(real) : b.source_bullet_ids } : b;
  };
  return {
    ...doc,
    summary: patch.summary?.trim() ? patch.summary.trim() : doc.summary,
    experience: doc.experience.map((e) => ({ ...e, bullets: e.bullets.map(fix) })),
    projects: doc.projects.map((p) => ({ ...p, bullets: p.bullets.map(fix) })),
  };
}

/** Selection that matches what a doc actually contains (so a trim pass can't add items back). */
export function selectionFromDoc(doc: ResumeDoc, sel: Selection): Selection {
  const keep = (list: Selection["experiences"], items: { id: string; bullets: unknown[] }[]) =>
    items.flatMap((it) => {
      const c = list.find((x) => x.id === it.id);
      return c ? [{ ...c, maxBullets: Math.max(1, it.bullets.length) }] : [];
    });
  return { experiences: keep(sel.experiences, doc.experience), projects: keep(sel.projects, doc.projects) };
}

/**
 * Last-resort trim (BUILD.md §10.3 step 6): drop the last bullet of the fullest, least relevant item,
 * then the last project, then achievements and certifications.
 */
export function deterministicTrimStep(doc: ResumeDoc): ResumeDoc | null {
  const items = [...doc.projects.map((p, i) => ({ kind: "p" as const, i, n: p.bullets.length })).reverse(), ...doc.experience.map((e, i) => ({ kind: "e" as const, i, n: e.bullets.length })).reverse()];
  const fullest = items.filter((x) => x.n > 1).sort((a, b) => b.n - a.n)[0];
  if (fullest) {
    const next = structuredClone(doc);
    if (fullest.kind === "p") next.projects[fullest.i].bullets.pop();
    else next.experience[fullest.i].bullets.pop();
    return next;
  }
  if (doc.projects.length > 1) return { ...doc, projects: doc.projects.slice(0, -1) };
  if (doc.achievements.length) return { ...doc, achievements: doc.achievements.slice(0, -1) };
  if (doc.certifications.length) return { ...doc, certifications: doc.certifications.slice(0, -1) };
  if (doc.summary) return { ...doc, summary: undefined };
  return null;
}
