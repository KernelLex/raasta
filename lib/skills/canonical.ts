import aliasesJson from "@/data/skill_aliases.json";

type AliasEntry = { category: string; aliases: string[]; noScan?: boolean };
const SKILLS = (aliasesJson as { skills: Record<string, AliasEntry> }).skills;

/** Matching key: case-insensitive, ignores spaces, dots, hyphens, underscores. Keeps + and #. */
export function skillKey(raw: string): string {
  return raw.toLowerCase().replace(/[\s._\-/]+/g, "").trim();
}

const byKey = new Map<string, string>();
for (const [name, entry] of Object.entries(SKILLS)) {
  byKey.set(skillKey(name), name);
  for (const alias of entry.aliases) if (!byKey.has(skillKey(alias))) byKey.set(skillKey(alias), name);
}

export const CANONICAL_SKILLS: { name: string; category: string; aliases: string[] }[] = Object.entries(SKILLS).map(
  ([name, e]) => ({ name, category: e.category, aliases: e.aliases }),
);

/** "JS" → "JavaScript", "postgres" → "PostgreSQL". Null when the skill isn't in our list. */
export function canonicalSkill(raw: string): string | null {
  const key = skillKey(raw);
  return key ? (byKey.get(key) ?? null) : null;
}

/** Canonicalises a list, keeping unknown skills as written (trimmed) and dropping duplicates. */
export function canonicalizeSkills(raw: string[], extra: Map<string, string> = new Map()): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const trimmed = r.trim();
    if (!trimmed) continue;
    // extra maps unknown names to a canonical name, or to "" for things that aren't skills.
    const name = canonicalSkill(trimmed) ?? extra.get(skillKey(trimmed)) ?? trimmed;
    if (!name) continue;
    const k = skillKey(name);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(name);
    }
  }
  return out;
}

// ── Finding skills inside free text (bullets) ─────────────
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const scanPatterns: { name: string; re: RegExp }[] = [];
for (const [name, entry] of Object.entries(SKILLS)) {
  // Soft skills appear in almost every job description; detecting them adds noise, not signal.
  if (entry.category === "soft") continue;
  // Very short terms ("ml", "cv", "os") cause false hits in prose, so only longer ones are scanned.
  const terms = (entry.noScan ? entry.aliases : [name, ...entry.aliases]).filter((t) => t.length > 2 || /[+#]/.test(t));
  for (const term of terms) {
    // Word-ish boundaries that also treat + and # as part of a word (C++, C#).
    const body = escape(term).replace(/\\\.|\s+/g, "[\\s.]?");
    scanPatterns.push({ name, re: new RegExp(`(?<![A-Za-z0-9+#])${body}(?![A-Za-z0-9+#])`, "i") });
  }
}

/** Canonical skills mentioned in a piece of text (deterministic; used for bullets.skills). */
export function findSkillsInText(text: string): string[] {
  const found = new Set<string>();
  for (const { name, re } of scanPatterns) if (re.test(text)) found.add(name);
  return [...found];
}

// ── Numbers inside text (bullets.metrics, provenance in Phase 4) ──
const METRIC_RE = /(?:[₹$€£]\s?)?\d[\d,]*(?:\.\d+)?\s?(?:%|percent\b|x\b|k\b|m\b|lpa\b|lakh\b|lakhs\b|crore\b|cr\b|\+)?/gi;

export function extractMetrics(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(METRIC_RE)) out.add(m[0].trim().replace(/\s+/g, " "));
  return [...out];
}
