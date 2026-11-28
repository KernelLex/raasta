import { z } from "zod";

/**
 * VaultDraft: the one shape the parser, the review screen, the vault editor and save_vault() share.
 * Dates are "" | "YYYY" | "YYYY-MM" strings so we never invent a month the resume didn't give.
 */
export const partialDate = z
  .string()
  .trim()
  .regex(/^(\d{4}(-(0[1-9]|1[0-2]))?)?$/, "Use YYYY or YYYY-MM");

const text = (max: number) => z.string().trim().max(max);
const id = z.uuid().optional();
const source = z.enum(["resume_import", "manual", "github", "ai_suggested"]).default("manual");

export const bulletSchema = z.object({
  id,
  text: text(600).min(1, "Bullet can't be empty"),
  source,
  verified: z.boolean().default(true),
});

export const experienceSchema = z.object({
  id,
  company: text(160).min(1, "Add the company"),
  title: text(160).min(1, "Add your title"),
  location: text(160).default(""),
  employment_type: text(40).default(""),
  start: partialDate.default(""),
  end: partialDate.default(""),
  is_current: z.boolean().default(false),
  description: text(2000).default(""),
  source,
  verified: z.boolean().default(true),
  bullets: z.array(bulletSchema).max(30).default([]),
});

export const projectSchema = z.object({
  id,
  name: text(160).min(1, "Add the project name"),
  url: text(500).default(""),
  repo_url: text(500).default(""),
  tech: z.array(text(60).min(1)).max(40).default([]),
  start: partialDate.default(""),
  end: partialDate.default(""),
  description: text(2000).default(""),
  source,
  verified: z.boolean().default(true),
  bullets: z.array(bulletSchema).max(30).default([]),
});

export const educationSchema = z.object({
  id,
  institution: text(200).min(1, "Add the institution"),
  degree: text(160).default(""),
  field: text(160).default(""),
  start: partialDate.default(""),
  end: partialDate.default(""),
  grade: text(60).default(""),
  details: text(1000).default(""),
});

export const certificationSchema = z.object({
  id,
  name: text(200).min(1, "Add the certificate name"),
  issuer: text(160).default(""),
  date: partialDate.default(""),
  url: text(500).default(""),
});

export const achievementSchema = z.object({
  id,
  text: text(600).min(1, "Describe the achievement"),
  date: partialDate.default(""),
  url: text(500).default(""),
});

export const skillSchema = z.object({
  id,
  name: text(60).min(1),
  source,
});

export const linkSchema = z.object({ label: text(40).default(""), url: text(500).min(1) });

export const basicsSchema = z.object({
  full_name: text(160).default(""),
  email: text(200).default(""),
  phone: text(40).default(""),
  location: text(160).default(""),
  headline: text(200).default(""),
  summary: text(2000).default(""),
  links: z.array(linkSchema).max(10).default([]),
});

export const vaultDraftSchema = z.object({
  basics: basicsSchema,
  experiences: z.array(experienceSchema).max(30).default([]),
  projects: z.array(projectSchema).max(40).default([]),
  education: z.array(educationSchema).max(15).default([]),
  certifications: z.array(certificationSchema).max(40).default([]),
  achievements: z.array(achievementSchema).max(40).default([]),
  skills: z.array(skillSchema).max(150).default([]),
});

export type VaultDraft = z.infer<typeof vaultDraftSchema>;
export type VaultDraftInput = z.input<typeof vaultDraftSchema>;
export type Experience = VaultDraft["experiences"][number];
export type Project = VaultDraft["projects"][number];
export type Bullet = Experience["bullets"][number];

export const emptyDraft = (): VaultDraft => vaultDraftSchema.parse({ basics: {} });

/**
 * The vault as AI features may use it: drafts the user hasn't confirmed yet (e.g. projects imported from GitHub,
 * BUILD.md §14/E4) are left out of tailoring, letters, answers, prep, scores and matching until confirmed.
 */
export function confirmedOnly(d: VaultDraft): VaultDraft {
  const keep = <T extends { verified: boolean; bullets: { verified: boolean }[] }>(items: T[]) =>
    items.filter((x) => x.verified).map((x) => ({ ...x, bullets: x.bullets.filter((b) => b.verified) }));
  return { ...d, experiences: keep(d.experiences), projects: keep(d.projects) };
}

// ── Partial dates ⇄ Postgres date + precision ────────────
export type DbDate = { date: string | null; precision: "month" | "year" | null };

export function toDbDate(d: string): DbDate {
  if (!d) return { date: null, precision: null };
  if (/^\d{4}$/.test(d)) return { date: `${d}-01-01`, precision: "year" };
  return { date: `${d}-01`, precision: "month" };
}

export function fromDbDate(date: string | null, precision: string | null): string {
  if (!date) return "";
  return precision === "year" ? date.slice(0, 4) : date.slice(0, 7);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function formatPartialDate(d: string): string {
  if (!d) return "";
  if (d.length === 4) return d;
  return `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
}

// ── Merging an import into an existing vault ─────────────
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/**
 * Adds imported items to the current vault without duplicating what's already there.
 * Existing items (and their ids) are kept untouched; basics only fill empty fields.
 */
export function mergeDrafts(current: VaultDraft, incoming: VaultDraft): VaultDraft {
  const basics = { ...current.basics };
  for (const k of ["full_name", "email", "phone", "location", "headline", "summary"] as const) {
    if (!basics[k]) basics[k] = incoming.basics[k];
  }
  const linkUrls = new Set(current.basics.links.map((l) => norm(l.url)));
  basics.links = [...current.basics.links, ...incoming.basics.links.filter((l) => !linkUrls.has(norm(l.url)))];

  const addNew = <T>(cur: T[], inc: T[], key: (x: T) => string) => {
    const seen = new Set(cur.map(key));
    return [...cur, ...inc.filter((x) => !seen.has(key(x)))];
  };

  return {
    basics,
    experiences: addNew(current.experiences, incoming.experiences, (e) => norm(`${e.company}|${e.title}|${e.start}`)),
    projects: addNew(current.projects, incoming.projects, (p) => norm(p.name)),
    education: addNew(current.education, incoming.education, (e) => norm(`${e.institution}|${e.degree}`)),
    certifications: addNew(current.certifications, incoming.certifications, (c) => norm(c.name)),
    achievements: addNew(current.achievements, incoming.achievements, (a) => norm(a.text)),
    skills: addNew(current.skills, incoming.skills, (s) => norm(s.name)),
  };
}

export function isDraftEmpty(d: VaultDraft): boolean {
  return (
    !d.basics.full_name &&
    d.experiences.length + d.projects.length + d.education.length + d.certifications.length + d.achievements.length + d.skills.length === 0
  );
}
