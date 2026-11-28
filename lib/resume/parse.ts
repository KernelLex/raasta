import { runParseResume, type AIParseability, type ParsedResume } from "@/lib/ai/tasks/parse-resume";
import type { RunDeps } from "@/lib/ai/run";
import { canonicalSkill, canonicalizeSkills, skillKey } from "@/lib/skills/canonical";
import { partialDate, vaultDraftSchema, type VaultDraft } from "@/lib/vault/draft";
import { extractResumeText, UnreadableFileError, type Extracted, type ResumeKind } from "./extract";

export type Parseability = AIParseability & {
  file_type: ResumeKind;
  file_size_bytes: number;
  page_count: number | null;
  /** Real, selectable text came out of the file (not a scan). */
  text_extractable: boolean;
};

const clean = (s: string) => s.replace(/\s+/g, " ").trim();
/** Dates the model returns in any other shape are dropped, never guessed. */
const date = (s: string) => (partialDate.safeParse(clean(s)).success ? clean(s) : "");

/** Parsed AI output → VaultDraft (all items marked as imported). Empty items are dropped. */
export function draftFromParsed(p: ParsedResume, skillMap: Map<string, string> = new Map()): VaultDraft {
  const bullets = (list: string[]) =>
    list.map(clean).filter(Boolean).map((text) => ({ text, source: "resume_import" as const, verified: true }));

  return vaultDraftSchema.parse({
    basics: {
      full_name: clean(p.basics.full_name),
      email: clean(p.basics.email),
      phone: clean(p.basics.phone),
      location: clean(p.basics.location),
      headline: clean(p.basics.headline),
      summary: p.basics.summary.trim(),
      links: p.basics.links.filter((l) => clean(l.url)).map((l) => ({ label: clean(l.label), url: clean(l.url) })),
    },
    experiences: p.experiences
      .filter((e) => clean(e.company) && clean(e.title))
      .map((e) => ({
        company: clean(e.company),
        title: clean(e.title),
        location: clean(e.location),
        employment_type: clean(e.employment_type),
        start: date(e.start),
        end: e.is_current ? "" : date(e.end),
        is_current: e.is_current,
        source: "resume_import",
        bullets: bullets(e.bullets),
      })),
    projects: p.projects
      .filter((x) => clean(x.name))
      .map((x) => ({
        name: clean(x.name),
        url: clean(x.url),
        repo_url: clean(x.repo_url),
        tech: canonicalizeSkills(x.tech, skillMap),
        start: date(x.start),
        end: date(x.end),
        description: x.description.trim(),
        source: "resume_import",
        bullets: bullets(x.bullets),
      })),
    education: p.education
      .filter((e) => clean(e.institution))
      .map((e) => ({
        institution: clean(e.institution),
        degree: clean(e.degree),
        field: clean(e.field),
        start: date(e.start),
        end: date(e.end),
        grade: clean(e.grade),
        details: e.details.trim(),
      })),
    certifications: p.certifications
      .filter((c) => clean(c.name))
      .map((c) => ({ name: clean(c.name), issuer: clean(c.issuer), date: date(c.date), url: clean(c.url) })),
    achievements: p.achievements
      .filter((a) => clean(a.text))
      .map((a) => ({ text: clean(a.text), date: date(a.date), url: clean(a.url) })),
    skills: canonicalizeSkills(p.skills, skillMap).map((name) => ({ name, source: "resume_import" })),
  });
}

export function buildParseability(ai: AIParseability, extracted: Extracted, sizeBytes: number): Parseability {
  return {
    ...ai,
    uses_tables: ai.uses_tables || extracted.hasTables === true,
    file_type: extracted.kind,
    file_size_bytes: sizeBytes,
    page_count: extracted.pages,
    text_extractable: extracted.text.replace(/\s/g, "").length >= 200,
  };
}

/** Skills the alias list doesn't know, for the skill_normalize pass. */
export function unknownSkills(p: ParsedResume): string[] {
  const all = [...p.skills, ...p.projects.flatMap((x) => x.tech)];
  const seen = new Set<string>();
  return all.filter((s) => {
    const k = skillKey(s);
    if (!k || canonicalSkill(s) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export type ParseResult = {
  parsed: ParsedResume;
  extracted: Extracted;
  parseability: Parseability;
  costUsd: number;
};

/** Text extraction + parse_resume. Used by the Inngest pipeline and the eval script. */
export async function parseResumeFile(
  args: { bytes: Uint8Array; kind: ResumeKind; fileName: string; userId: string | null },
  deps: RunDeps,
): Promise<ParseResult> {
  const extracted = await extractResumeText(args.bytes, args.kind);
  if (args.kind === "docx" && extracted.text.length < 50) throw new UnreadableFileError("document has almost no text");

  const res =
    args.kind === "pdf"
      ? await runParseResume({ kind: "pdf", base64: Buffer.from(args.bytes).toString("base64"), fileName: args.fileName }, args.userId, deps)
      : await runParseResume({ kind: "docx", text: extracted.text, fileName: args.fileName }, args.userId, deps);

  return {
    parsed: res.output,
    extracted,
    parseability: buildParseability(res.output.parseability, extracted, args.bytes.byteLength),
    costUsd: res.costUsd,
  };
}
