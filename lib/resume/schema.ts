import { z } from "zod";

/**
 * Canonical ResumeDoc (BUILD.md §10.1). The master resume and every tailored resume are a ResumeDoc;
 * PDF, DOCX, scoring and provenance all read this one shape.
 */
export const SECTIONS = ["summary", "skills", "experience", "projects", "education", "certifications", "achievements"] as const;
export type Section = (typeof SECTIONS)[number];

export const SECTION_HEADINGS: Record<Section, string> = {
  summary: "Summary",
  skills: "Skills",
  experience: "Experience",
  projects: "Projects",
  education: "Education",
  certifications: "Certifications",
  achievements: "Achievements",
};

export const resumeBulletSchema = z.object({
  id: z.string(),
  text: z.string().min(1),
  source_bullet_ids: z.array(z.string()),
});

export const resumeDocSchema = z.object({
  basics: z.object({
    name: z.string(),
    email: z.string().optional(),
    phone: z.string().optional(),
    location: z.string().optional(),
    links: z.array(z.object({ label: z.string(), url: z.string() })),
    headline: z.string().optional(),
  }),
  summary: z.string().optional(),
  skills: z.array(z.object({ group: z.string(), items: z.array(z.string()) })),
  experience: z.array(
    z.object({
      id: z.string(),
      company: z.string(),
      title: z.string(),
      location: z.string().optional(),
      start: z.string().optional(),
      end: z.string().optional(), // "YYYY", "YYYY-MM" or "Present"
      bullets: z.array(resumeBulletSchema),
    }),
  ),
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      link: z.string().optional(),
      tech: z.array(z.string()),
      bullets: z.array(resumeBulletSchema),
    }),
  ),
  education: z.array(
    z.object({ institution: z.string(), degree: z.string().optional(), field: z.string().optional(), start: z.string().optional(), end: z.string().optional(), grade: z.string().optional() }),
  ),
  certifications: z.array(z.object({ name: z.string(), issuer: z.string().optional(), date: z.string().optional() })),
  achievements: z.array(z.object({ text: z.string() })),
  section_order: z.array(z.enum(SECTIONS)),
});

export type ResumeDoc = z.infer<typeof resumeDocSchema>;
export type ResumeBullet = z.infer<typeof resumeBulletSchema>;

/** Provenance per output bullet (BUILD.md §10.4). "summary" is a key too. */
export type ProvenanceStatus = "ok" | "unverified" | "approved";
export type ProvenanceEntry = { source_ids: string[]; status: ProvenanceStatus; reasons: string[] };
export type Provenance = Record<string, ProvenanceEntry>;

export const provenanceSchema = z.record(
  z.string(),
  z.object({ source_ids: z.array(z.string()), status: z.enum(["ok", "unverified", "approved"]), reasons: z.array(z.string()) }),
);

/** Download is blocked while anything is still unverified (not ok and not approved). */
export const unverifiedKeys = (p: Provenance) => Object.entries(p).filter(([, v]) => v.status === "unverified").map(([k]) => k);

export const TEMPLATES = ["classic", "modern", "compact"] as const;
export type TemplateName = (typeof TEMPLATES)[number];
