import { canonicalSkill, findSkillsInText, skillKey } from "@/lib/skills/canonical";
import type { VaultDraft } from "@/lib/vault/draft";
import type { Provenance, ProvenanceEntry, ResumeDoc } from "./schema";

/**
 * The anti-fabrication guard (BUILD.md §10.4). Every output bullet must cite vault bullets from the
 * same role/project, and may only contain numbers and technologies those sources (or the user's own
 * skills) support. Anything else is "unverified" and blocks download until the user approves or edits it.
 */

// ── Numbers ─────────────────────────────────────────────
const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100, thousand: 1000, dozen: 12,
  double: 2, doubled: 2, triple: 3, tripled: 3, twice: 2, thrice: 3, half: 0.5, halved: 0.5,
};
const MULTIPLIER: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, mn: 1e6, million: 1e6, l: 1e5, lakh: 1e5, lakhs: 1e5, lac: 1e5, cr: 1e7, crore: 1e7, crores: 1e7, b: 1e9, bn: 1e9, billion: 1e9 };

// Digits not glued to letters before them (so "S3", "ES6", "Web3" aren't numbers), with an optional unit after.
const NUM_RE = /(?<![A-Za-z0-9.])(\d+(?:[.,]\d+)*)\s*(%|percent\b|per cent\b|x\b|k\b|m\b|mn\b|million\b|lakhs?\b|lac\b|l\b|crores?\b|cr\b|bn?\b|billion\b)?/gi;
const WORD_RE = new RegExp(`\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b(\\s*(?:%|percent\\b))?`, "gi");

/** Canonical numeric values in a text: "40%" and "40 percent" → "40%"; "10k" and "10,000" → "10000". */
export function numbersIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(NUM_RE)) {
    const raw = m[1];
    // Indian (1,00,000) and western (100,000) grouping both collapse; a single comma+3 digits is grouping, else decimal.
    const value = /^\d{1,3}(,\d{2,3})+$/.test(raw) ? Number(raw.replace(/,/g, "")) : Number(raw.replace(/,/g, "."));
    if (!Number.isFinite(value)) continue;
    const unit = (m[2] ?? "").toLowerCase().trim();
    if (unit === "%" || unit.startsWith("percent") || unit.startsWith("per cent")) out.add(`${value}%`);
    else if (unit === "x") out.add(`${value}x`);
    else out.add(String(unit && MULTIPLIER[unit] ? value * MULTIPLIER[unit] : value));
  }
  for (const m of text.matchAll(WORD_RE)) {
    const value = NUMBER_WORDS[m[1].toLowerCase()];
    out.add(m[2] ? `${value}%` : String(value));
  }
  return out;
}

const skillsIn = (text: string) => new Set(findSkillsInText(text).map((s) => skillKey(s)));

// ── Vault index ─────────────────────────────────────────
export type VaultIndex = {
  bullets: Map<string, { text: string; ownerId: string }>;
  ownerTech: Map<string, Set<string>>;
  /** Years from each role's/project's own dates ("since 2023" is a vault fact for that item). */
  ownerYears: Map<string, Set<string>>;
  userSkills: Set<string>;
  allNumbers: Set<string>;
  allSkills: Set<string>;
};

export function buildVaultIndex(d: VaultDraft): VaultIndex {
  const bullets = new Map<string, { text: string; ownerId: string }>();
  const ownerTech = new Map<string, Set<string>>();
  const ownerYears = new Map<string, Set<string>>();
  const years = (...dates: string[]) => new Set(dates.filter(Boolean).map((x) => String(Number(x.slice(0, 4)))));
  for (const e of d.experiences) {
    if (e.id) ownerYears.set(e.id, years(e.start, e.end, e.is_current ? String(new Date().getFullYear()) : ""));
    for (const b of e.bullets) if (b.id && e.id) bullets.set(b.id, { text: b.text, ownerId: e.id });
  }
  for (const p of d.projects) {
    if (p.id) {
      ownerTech.set(p.id, new Set(p.tech.map((t) => skillKey(canonicalSkill(t) ?? t))));
      ownerYears.set(p.id, years(p.start, p.end));
    }
    for (const b of p.bullets) if (b.id && p.id) bullets.set(b.id, { text: b.text, ownerId: p.id });
  }
  // Every date in the vault is a fact the summary may state (graduation year, start year…).
  const allYears = years(
    ...d.experiences.flatMap((e) => [e.start, e.end]),
    ...d.projects.flatMap((p) => [p.start, p.end]),
    ...d.education.flatMap((e) => [e.start, e.end]),
    ...d.certifications.map((c) => c.date),
    ...d.achievements.map((a) => a.date),
  );
  const userSkills = new Set(d.skills.map((s) => skillKey(canonicalSkill(s.name) ?? s.name)));
  const allText = [
    d.basics.headline,
    d.basics.summary,
    ...[...d.experiences, ...d.projects].flatMap((x) => x.bullets.map((b) => b.text)),
    ...d.education.map((e) => `${e.degree} ${e.field} ${e.grade} ${e.details}`),
    ...d.certifications.map((c) => c.name),
    ...d.achievements.map((a) => a.text),
  ].join("\n");
  const allSkills = new Set([...userSkills, ...skillsIn(allText), ...[...ownerTech.values()].flatMap((s) => [...s])]);
  return { bullets, ownerTech, ownerYears, userSkills, allNumbers: new Set([...numbersIn(allText), ...allYears]), allSkills };
}

// ── Checks ──────────────────────────────────────────────
export function checkBullet(text: string, sourceIds: string[], ownerId: string, v: VaultIndex): ProvenanceEntry {
  const reasons: string[] = [];
  if (sourceIds.length === 0) reasons.push("No source in your vault");
  const sources: string[] = [];
  for (const id of sourceIds) {
    const src = v.bullets.get(id);
    if (!src) reasons.push("Cites something that isn't in your vault");
    else if (src.ownerId !== ownerId) reasons.push("Uses a point from a different role or project");
    else sources.push(src.text);
  }
  const sourceText = sources.join("\n");

  const allowedNumbers = new Set([...numbersIn(sourceText), ...(v.ownerYears.get(ownerId) ?? [])]);
  const extraNumbers = [...numbersIn(text)].filter((n) => !allowedNumbers.has(n));
  if (extraNumbers.length) reasons.push(`Number not in your vault: ${extraNumbers.join(", ")}`);

  const allowedSkills = new Set([...skillsIn(sourceText), ...(v.ownerTech.get(ownerId) ?? []), ...v.userSkills]);
  const extraSkills = findSkillsInText(text).filter((s) => !allowedSkills.has(skillKey(s)));
  if (extraSkills.length) reasons.push(`Technology not in your vault: ${extraSkills.join(", ")}`);

  return { source_ids: sourceIds, status: reasons.length ? "unverified" : "ok", reasons };
}

/** The summary has no single source: its numbers and technologies must exist somewhere in the vault. */
export function checkSummary(text: string, v: VaultIndex): ProvenanceEntry {
  const reasons: string[] = [];
  const extraNumbers = [...numbersIn(text)].filter((n) => !v.allNumbers.has(n));
  if (extraNumbers.length) reasons.push(`Number not in your vault: ${extraNumbers.join(", ")}`);
  const extraSkills = findSkillsInText(text).filter((s) => !v.allSkills.has(skillKey(s)));
  if (extraSkills.length) reasons.push(`Technology not in your vault: ${extraSkills.join(", ")}`);
  if (/\b(I|my|me)\b/.test(text)) reasons.push("Uses first person");
  return { source_ids: [], status: reasons.length ? "unverified" : "ok", reasons };
}

export type ProvenanceResult = { doc: ResumeDoc; provenance: Provenance; removed: string[] };

/**
 * Validates a whole document. Skills-section items and project tech not backed by the vault are removed
 * outright (they're lists, not claims to review). Bullets the user approved before keep "approved" while
 * their text is unchanged; bullets the user edited themselves count as approved.
 */
export function checkProvenance(
  doc: ResumeDoc,
  vault: VaultDraft,
  prev?: { doc: ResumeDoc; provenance: Provenance; userEdited?: Set<string> },
): ProvenanceResult {
  const v = buildVaultIndex(vault);
  const removed: string[] = [];
  const provenance: Provenance = {};

  const prevText = new Map<string, string>();
  if (prev) {
    for (const item of [...prev.doc.experience, ...prev.doc.projects]) for (const b of item.bullets) prevText.set(b.id, b.text);
    if (prev.doc.summary) prevText.set("summary", prev.doc.summary);
  }
  const carry = (key: string, text: string, entry: ProvenanceEntry): ProvenanceEntry => {
    if (entry.status !== "unverified" || !prev) return entry;
    if (prev.userEdited?.has(key)) return { ...entry, status: "approved", reasons: [...entry.reasons, "Edited by you"] };
    const before = prev.provenance[key];
    if (before?.status === "approved" && prevText.get(key) === text) return { ...entry, status: "approved" };
    return entry;
  };

  const experience = doc.experience.map((e) => ({
    ...e,
    bullets: e.bullets.map((b) => {
      provenance[b.id] = carry(b.id, b.text, checkBullet(b.text, b.source_bullet_ids, e.id, v));
      return b;
    }),
  }));

  const projects = doc.projects.map((p) => {
    const allowedTech = v.ownerTech.get(p.id) ?? new Set<string>();
    const tech = p.tech.filter((t) => {
      const ok = allowedTech.has(skillKey(canonicalSkill(t) ?? t));
      if (!ok) removed.push(`${p.name}: ${t}`);
      return ok;
    });
    return {
      ...p,
      tech,
      bullets: p.bullets.map((b) => {
        provenance[b.id] = carry(b.id, b.text, checkBullet(b.text, b.source_bullet_ids, p.id, v));
        return b;
      }),
    };
  });

  const skills = doc.skills
    .map((g) => ({
      ...g,
      items: g.items.filter((s) => {
        const ok = v.allSkills.has(skillKey(canonicalSkill(s) ?? s));
        if (!ok) removed.push(`Skills: ${s}`);
        return ok;
      }),
    }))
    .filter((g) => g.items.length > 0);

  if (doc.summary) provenance.summary = carry("summary", doc.summary, checkSummary(doc.summary, v));

  return { doc: { ...doc, experience, projects, skills }, provenance, removed };
}
