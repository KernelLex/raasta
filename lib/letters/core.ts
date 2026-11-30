import { z } from "zod";
import { checkSummary, type VaultIndex } from "@/lib/resume/provenance";

/**
 * Cover letter, cold email and LinkedIn note (BUILD.md §14/E1). Pure helpers: limits, trimming and the
 * same number/technology check the resume uses, so nothing in a letter goes beyond the vault.
 */
export const TONES = ["warm", "formal", "direct"] as const;
export type Tone = (typeof TONES)[number];
export const TONE_LABEL: Record<Tone, string> = { warm: "Warm", formal: "Formal", direct: "Direct" };

export const LIMITS = { coverWords: 250, emailWords: 120, subjectChars: 80, noteChars: 300, noteCharsMin: 150, noteCharsMax: 600 } as const;

export const wordCount = (s: string) => (s.trim().match(/\S+/g) ?? []).length;
/**
 * A sentence ends at . ! or ? followed by a space or the end of the text, so "8.9", "B.Tech" and "Node.js" stay whole.
 * (Splitting at every full stop broke them, and rejoining with a space printed "CGPA of 8. 9".)
 */
const sentences = (s: string) => s.match(/[\s\S]*?[.!?]+["')\]]*(?=\s|$)|[\s\S]+$/g)?.map((x) => x.trim()).filter(Boolean) ?? [];

/** Trims whole sentences (from the end of the longest paragraph) until the paragraphs fit. */
export function fitWords(paragraphs: string[], max: number): string[] {
  const ps = paragraphs.map((p) => sentences(p));
  const total = () => ps.reduce((n, p) => n + wordCount(p.join(" ")), 0);
  while (total() > max) {
    const i = ps.reduce((best, p, idx) => (p.length > 1 && wordCount(p.join(" ")) > wordCount(ps[best].join(" ")) ? idx : best), ps.findIndex((p) => p.length > 1));
    if (i < 0) break;
    ps[i].pop();
  }
  let out = ps.map((p) => p.join(" "));
  // Still over (one-sentence paragraphs): cut words at the end, ending cleanly.
  while (wordCount(out.join(" ")) > max) {
    const last = out.length - 1;
    const words = out[last].split(/\s+/);
    const over = wordCount(out.join(" ")) - max;
    if (words.length <= over) out = out.slice(0, last);
    else out[last] = `${words.slice(0, words.length - over).join(" ").replace(/[,;:]$/, "")}.`;
  }
  return out.filter(Boolean);
}

/** Cuts text to a character limit at a sentence (else word) boundary. Never mid-word. */
export function fitChars(text: string, max: number): string {
  const t = text.trim();
  if (t.length <= max) return t;
  let out = "";
  for (const s of sentences(t)) {
    if ((out ? `${out} ${s}` : s).length > max) break;
    out = out ? `${out} ${s}` : s;
  }
  if (out) return out;
  // Look one character past the limit so a cut that lands exactly on a word boundary keeps that word.
  return t.slice(0, max + 1).replace(/\s+\S*$/, "").replace(/[,;:]$/, "");
}

export type LetterIssue = { part: string; reasons: string[] };

/** Numbers and technologies must be in the vault (same check as resume summaries, first person allowed). */
export function checkParts(parts: { part: string; text: string }[], index: VaultIndex): LetterIssue[] {
  return parts
    .map(({ part, text }) => {
      const r = checkSummary(text.replace(/\b(I|my|me|I'm|I've)\b/g, "they"), index);
      return { part, reasons: r.status === "ok" ? [] : r.reasons };
    })
    .filter((x) => x.reasons.length);
}

// ── Stored documents (generated_docs.content) ────────────────────────────────

export const coverLetterDocSchema = z.object({
  version: z.literal(1),
  tone: z.enum(TONES),
  resumeVersionId: z.string().nullable(),
  name: z.string(),
  greeting: z.string(),
  paragraphs: z.array(z.string()).min(1).max(5),
  sign_off: z.string(),
  issues: z.array(z.object({ part: z.string(), reasons: z.array(z.string()) })),
  approved: z.boolean(),
  edited: z.boolean(),
});
export type CoverLetterDoc = z.infer<typeof coverLetterDocSchema>;

const issuesSchema = z.array(z.object({ part: z.string(), reasons: z.array(z.string()) }));

export const coldEmailDocSchema = z.object({ version: z.literal(1), tone: z.enum(TONES), subject: z.string(), body: z.string(), issues: issuesSchema, approved: z.boolean() });
export type ColdEmailDoc = z.infer<typeof coldEmailDocSchema>;

export const linkedinNoteDocSchema = z.object({ version: z.literal(1), tone: z.enum(TONES), note: z.string(), limit: z.number().int(), issues: issuesSchema, approved: z.boolean() });
export type LinkedinNoteDoc = z.infer<typeof linkedinNoteDocSchema>;

export const letterBody = (d: Pick<CoverLetterDoc, "paragraphs">) => d.paragraphs.join("\n\n");
export const coverLetterText = (d: CoverLetterDoc) => [d.greeting, ...d.paragraphs, d.sign_off, d.name].filter(Boolean).join("\n\n");

/** A letter can be downloaded/attached when nothing is unverified, or the user approved/edited it. */
export const letterReady = (d: { issues: LetterIssue[]; approved: boolean }) => d.issues.length === 0 || d.approved;
