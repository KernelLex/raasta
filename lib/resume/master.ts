import { canonicalSkill, CANONICAL_SKILLS } from "@/lib/skills/canonical";
import type { VaultDraft } from "@/lib/vault/draft";
import type { ResumeDoc, Section } from "./schema";

const CATEGORY_GROUP: Record<string, string> = {
  language: "Languages",
  web: "Frontend",
  frontend: "Frontend",
  mobile: "Mobile",
  backend: "Backend",
  database: "Databases",
  cloud: "Cloud & DevOps",
  devops: "Cloud & DevOps",
  data: "Data & AI",
  testing: "Testing",
  tools: "Tools",
  design: "Tools",
  cs: "Fundamentals",
};
const categoryOf = new Map(CANONICAL_SKILLS.map((s) => [s.name, s.category]));

/** Groups skill names by category for the Skills section ("Languages: …", "Backend: …"). */
export function groupSkills(names: string[]): ResumeDoc["skills"] {
  const groups = new Map<string, string[]>();
  for (const raw of names) {
    const name = canonicalSkill(raw) ?? raw;
    const group = CATEGORY_GROUP[categoryOf.get(name) ?? ""] ?? "Other";
    const list = groups.get(group) ?? [];
    if (!list.includes(name)) list.push(name);
    groups.set(group, list);
  }
  const order = ["Languages", "Frontend", "Backend", "Mobile", "Databases", "Cloud & DevOps", "Data & AI", "Testing", "Tools", "Fundamentals", "Other"];
  return order.filter((g) => groups.has(g)).map((g) => ({ group: g, items: groups.get(g)! }));
}

/** Freshers lead with education and projects (country_rules / §10.2). */
export function sectionOrder(d: Pick<VaultDraft, "experiences">): Section[] {
  return d.experiences.length === 0
    ? ["summary", "education", "projects", "skills", "certifications", "achievements"]
    : ["summary", "experience", "projects", "skills", "education", "certifications", "achievements"];
}

/** The vault's facts that never change between versions: header, education, certs, achievements. */
export function fixedParts(d: VaultDraft): Pick<ResumeDoc, "basics" | "education" | "certifications" | "achievements"> {
  return {
    basics: {
      name: d.basics.full_name,
      email: d.basics.email || undefined,
      phone: d.basics.phone || undefined,
      location: d.basics.location || undefined,
      links: d.basics.links.map((l) => ({ label: l.label || l.url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0], url: l.url })),
      headline: d.basics.headline || undefined,
    },
    education: d.education.map((e) => ({
      institution: e.institution,
      degree: e.degree || undefined,
      field: e.field || undefined,
      start: e.start || undefined,
      end: e.end || undefined,
      grade: e.grade || undefined,
    })),
    certifications: d.certifications.map((c) => ({ name: c.name, issuer: c.issuer || undefined, date: c.date || undefined })),
    achievements: d.achievements.map((a) => ({ text: a.text })),
  };
}

/** Everything in the vault as one ResumeDoc. Each bullet cites itself. Used as the "before" for ATS scoring. */
export function masterResume(d: VaultDraft): ResumeDoc {
  return {
    ...fixedParts(d),
    summary: d.basics.summary || undefined,
    skills: groupSkills([...d.skills.map((s) => s.name)]),
    experience: d.experiences.map((e) => ({
      id: e.id ?? "",
      company: e.company,
      title: e.title,
      location: e.location || undefined,
      start: e.start || undefined,
      end: e.is_current ? "Present" : e.end || undefined,
      bullets: e.bullets.map((b) => ({ id: b.id ?? "", text: b.text, source_bullet_ids: b.id ? [b.id] : [] })),
    })),
    projects: d.projects.map((p) => ({
      id: p.id ?? "",
      name: p.name,
      link: p.repo_url || p.url || undefined,
      tech: p.tech,
      bullets: p.bullets.map((b) => ({ id: b.id ?? "", text: b.text, source_bullet_ids: b.id ? [b.id] : [] })),
    })),
    section_order: sectionOrder(d),
  };
}

/** Plain text of a ResumeDoc, section by section (for critique input, diffs and self-tests). */
export function resumeToText(doc: ResumeDoc, opts: { includeContact?: boolean } = {}): string {
  const out: string[] = [];
  if (opts.includeContact !== false) {
    out.push(doc.basics.name);
    out.push([doc.basics.email, doc.basics.phone, doc.basics.location, ...doc.basics.links.map((l) => l.url)].filter(Boolean).join(" | "));
  }
  if (doc.basics.headline) out.push(doc.basics.headline);
  for (const s of doc.section_order) {
    if (s === "summary" && doc.summary) out.push("\nSUMMARY", doc.summary);
    if (s === "skills" && doc.skills.length) out.push("\nSKILLS", ...doc.skills.map((g) => `${g.group}: ${g.items.join(", ")}`));
    if (s === "experience" && doc.experience.length) {
      out.push("\nEXPERIENCE");
      for (const e of doc.experience) {
        out.push(`${e.title}, ${e.company}${e.location ? `, ${e.location}` : ""} (${[e.start, e.end].filter(Boolean).join(" – ")})`);
        for (const b of e.bullets) out.push(`- [${b.id}] ${b.text}`);
      }
    }
    if (s === "projects" && doc.projects.length) {
      out.push("\nPROJECTS");
      for (const p of doc.projects) {
        out.push(`${p.name}${p.tech.length ? ` (${p.tech.join(", ")})` : ""}`);
        for (const b of p.bullets) out.push(`- [${b.id}] ${b.text}`);
      }
    }
    if (s === "education" && doc.education.length) out.push("\nEDUCATION", ...doc.education.map((e) => [e.institution, [e.degree, e.field].filter(Boolean).join(" "), [e.start, e.end].filter(Boolean).join(" – "), e.grade].filter(Boolean).join(", ")));
    if (s === "certifications" && doc.certifications.length) out.push("\nCERTIFICATIONS", ...doc.certifications.map((c) => [c.name, c.issuer, c.date].filter(Boolean).join(", ")));
    if (s === "achievements" && doc.achievements.length) out.push("\nACHIEVEMENTS", ...doc.achievements.map((a) => `- ${a.text}`));
  }
  return out.join("\n");
}
