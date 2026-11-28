import { createHash } from "node:crypto";
import { canonicalSkill, skillKey } from "@/lib/skills/canonical";
import type { VaultDraft } from "@/lib/vault/draft";
import { checkMissingInfo } from "@/lib/vault/missing-info";

/**
 * General Resume Score, 0–100 (BUILD.md §11.1). Everything here is deterministic: the same vault,
 * file flags, demand list and cached rubric always give the same score. Every deduction carries a fix.
 * UI label: "Our estimate. Real ATS systems vary."
 */

export type ParseabilityFlags = {
  text_extractable?: boolean;
  multi_column?: boolean;
  uses_tables?: boolean;
  uses_images_or_icons?: boolean;
  contact_in_header_footer?: boolean;
  nonstandard_section_names?: string[];
  file_type?: string;
  file_size_bytes?: number;
};

export type Rubric = {
  specificity: { score: number; reason: string };
  achievement: { score: number; reason: string };
  voice: { score: number; reason: string };
  fixes: { ref: string; issue: string; fix: string }[];
};

export type ScoreLine = { label: string; max: number; earned: number };
export type Fix = { part: PartKey; message: string; points: number };
export type PartKey = "parseability" | "completeness" | "writing" | "relevance";
export type ScorePart = { key: PartKey; label: string; max: number; earned: number; lines: ScoreLine[]; pending?: string };
export type ResumeScore = { total: number; parts: ScorePart[]; fixes: Fix[] };

const ACTION_VERBS = new Set(
  (
    "achieved accelerated added analysed analyzed architected automated balanced boosted built calculated championed " +
    "cleaned coached collaborated completed conducted configured consolidated converted coordinated created cut debugged " +
    "decreased defined delivered deployed designed developed devised diagnosed directed documented doubled drafted drove " +
    "enabled engineered enhanced established evaluated executed expanded facilitated fixed formulated founded generated " +
    "grew guided handled headed helped identified implemented improved increased initiated innovated installed integrated " +
    "introduced investigated launched led maintained managed mapped mentored merged migrated modelled modeled modernised " +
    "modernized monitored moved negotiated optimised optimized orchestrated organised organized overhauled owned partnered " +
    "performed piloted planned presented prioritised prioritized produced programmed prototyped published raised ran " +
    "rebuilt reduced refactored resolved restructured revamped reviewed rewrote saved scaled scripted secured selected " +
    "set shipped simplified solved spearheaded standardised standardized started streamlined strengthened structured " +
    "supervised supported taught tested trained transformed translated tripled troubleshot turned unified upgraded used " +
    "validated wrote " +
    // present tense, for current roles
    "build lead manage design develop own run maintain drive create write mentor ship scale"
  ).split(/\s+/),
);

const firstWord = (t: string) => t.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "") ?? "";
const words = (t: string) => t.trim().split(/\s+/).filter(Boolean).length;
const round1 = (n: number) => Math.round(n * 10) / 10;

type LabeledBullet = { text: string; where: string; index: number };

function labeledBullets(d: VaultDraft): LabeledBullet[] {
  return [
    ...d.experiences.flatMap((e) => e.bullets.map((b, i) => ({ text: b.text, where: e.company || e.title, index: i + 1 }))),
    ...d.projects.flatMap((p) => p.bullets.map((b, i) => ({ text: b.text, where: p.name, index: i + 1 }))),
  ];
}

/** Hash of the content the AI rubric looks at; the rubric is reused until this changes. */
export function rubricHash(d: VaultDraft): string {
  const content = JSON.stringify({ h: d.basics.headline, s: d.basics.summary, b: labeledBullets(d).map((b) => b.text) });
  return createHash("sha256").update(content).digest("hex").slice(0, 32);
}

export function scoreResume(input: {
  draft: VaultDraft;
  parseability: ParseabilityFlags | null;
  demandSkills: string[] | null;
  roleLabel?: string;
  rubric: Rubric | null;
}): ResumeScore {
  const { draft, parseability: f, demandSkills, rubric } = input;
  const fixes: Fix[] = [];
  const parts: ScorePart[] = [];

  // ── Parseability (25) ───────────────────────────────
  {
    const lines: ScoreLine[] = [];
    const add = (label: string, max: number, ok: boolean | number, fix: string) => {
      const earned = typeof ok === "number" ? ok : ok ? max : 0;
      lines.push({ label, max, earned });
      if (earned < max) fixes.push({ part: "parseability", message: fix, points: max - earned });
    };
    if (!f) {
      // Built in Raasta (no uploaded file): the resumes we generate pass every check.
      lines.push({ label: "Readable by hiring systems", max: 25, earned: 25 });
    } else {
      add("Text can be read", 8, f.text_extractable !== false, "Your file looks like a scan. Hiring systems can't read it; use a text PDF, like the ones we make.");
      add("Single column", 5, !f.multi_column, "Your resume uses columns. Hiring systems often read columns out of order; a single column is safer.");
      const odd = f.nonstandard_section_names ?? [];
      add("Standard headings", 4, odd.length === 0, `Rename unusual headings (${odd.join(", ")}) to standard ones like Experience, Projects, Education.`);
      add("Contact details in the body", 3, !f.contact_in_header_footer, "Move your contact details out of the page header/footer into the body.");
      const issues = Number(Boolean(f.uses_tables)) + Number(Boolean(f.uses_images_or_icons));
      add(
        "No content in tables or images",
        3,
        3 - issues * 1.5,
        f.uses_tables && f.uses_images_or_icons
          ? "Avoid tables, icons and images for content: hiring systems skip or scramble them."
          : f.uses_tables
            ? "Avoid tables for content: hiring systems often scramble them."
            : "Avoid icons and images for content: hiring systems skip them.",
      );
      const size = f.file_size_bytes ?? 0;
      add("File type and size", 2, size <= 2 * 1024 * 1024 ? 2 : 1, "Keep the file under 2 MB.");
    }
    parts.push({ key: "parseability", label: "Readable by hiring systems", max: 25, earned: round1(lines.reduce((s, l) => s + l.earned, 0)), lines });
  }

  // ── Completeness (15) ───────────────────────────────
  {
    const report = checkMissingInfo(draft);
    const earned = round1((15 * report.percent) / 100);
    const per = report.checks ? 15 / report.checks : 0;
    for (const m of report.items) fixes.push({ part: "completeness", message: m.message, points: round1(per) });
    parts.push({ key: "completeness", label: "Complete details", max: 15, earned, lines: [{ label: "Details we check for", max: 15, earned }] });
  }

  // ── Writing & impact (35 = 20 deterministic + 15 AI rubric) ──
  {
    const bullets = labeledBullets(draft);
    const lines: ScoreLine[] = [];
    if (bullets.length === 0) {
      lines.push({ label: "Points with numbers", max: 10, earned: 0 }, { label: "Start with an action word", max: 5, earned: 0 }, { label: "Good length (8–30 words)", max: 5, earned: 0 });
      fixes.push({ part: "writing", message: "Add points about what you did under your experience or projects.", points: 20 });
    } else {
      const n = bullets.length;
      const noNumbers = bullets.filter((b) => !/\d/.test(b.text));
      const numbersEarned = round1(10 * Math.min(1, (n - noNumbers.length) / n / 0.6));
      lines.push({ label: "Points with numbers", max: 10, earned: numbersEarned });
      if (numbersEarned < 10) {
        const per = round1((10 - numbersEarned) / Math.max(1, noNumbers.length));
        for (const b of noNumbers.slice(0, 3)) {
          fixes.push({ part: "writing", message: `Point ${b.index} under ${b.where} has no measurable outcome. Add a number if you have one.`, points: per });
        }
      }

      const weakStart = bullets.filter((b) => !ACTION_VERBS.has(firstWord(b.text)) && !/ed$/.test(firstWord(b.text)));
      const verbsEarned = round1(5 * Math.min(1, (n - weakStart.length) / n / 0.9));
      lines.push({ label: "Start with an action word", max: 5, earned: verbsEarned });
      if (verbsEarned < 5) {
        const per = round1((5 - verbsEarned) / Math.max(1, weakStart.length));
        for (const b of weakStart.slice(0, 3)) {
          fixes.push({ part: "writing", message: `Start point ${b.index} under ${b.where} with an action word, like Built, Led or Improved.`, points: per });
        }
      }

      const badLength = bullets.filter((b) => words(b.text) < 8 || words(b.text) > 30);
      const lengthEarned = round1((5 * (n - badLength.length)) / n);
      lines.push({ label: "Good length (8–30 words)", max: 5, earned: lengthEarned });
      if (lengthEarned < 5) {
        const per = round1((5 - lengthEarned) / Math.max(1, badLength.length));
        for (const b of badLength.slice(0, 3)) {
          const w = words(b.text);
          fixes.push({ part: "writing", message: `Point ${b.index} under ${b.where} is ${w} words. ${w < 8 ? "Say a bit more about what it achieved" : "Trim it"} (aim for 8–30).`, points: per });
        }
      }
    }

    let pending: string | undefined;
    if (rubric) {
      const rubricLines: [string, { score: number }][] = [
        ["Specific, not vague", rubric.specificity],
        ["Results, not just duties", rubric.achievement],
        ["Clear voice, no clichés", rubric.voice],
      ];
      for (const [label, r] of rubricLines) lines.push({ label, max: 5, earned: Math.max(0, Math.min(5, Math.round(r.score))) });
      const lost = rubricLines.reduce((s, [, r]) => s + (5 - Math.max(0, Math.min(5, Math.round(r.score)))), 0);
      if (lost > 0) {
        const per = round1(lost / Math.max(1, rubric.fixes.length));
        for (const x of rubric.fixes.slice(0, 5)) fixes.push({ part: "writing", message: x.fix, points: per });
        if (rubric.fixes.length === 0) fixes.push({ part: "writing", message: rubric.achievement.reason || "Make your points more specific.", points: lost });
      }
    } else {
      pending = "The writing review runs shortly after you save your vault.";
    }
    parts.push({ key: "writing", label: "Writing and impact", max: 35, earned: round1(lines.reduce((s, l) => s + l.earned, 0)), lines, pending });
  }

  // ── Relevance (25) ──────────────────────────────────
  {
    if (!demandSkills || demandSkills.length === 0) {
      parts.push({
        key: "relevance",
        label: "Fit for your target role",
        max: 25,
        earned: 0,
        lines: [],
        pending: "Set your target roles in preferences and we'll check the skills employers ask for.",
      });
    } else {
      const top = demandSkills.slice(0, 12);
      const have = new Set(draft.skills.map((s) => skillKey(canonicalSkill(s.name) ?? s.name)));
      const missing = top.filter((s) => !have.has(skillKey(canonicalSkill(s) ?? s)));
      const earned = round1((25 * (top.length - missing.length)) / top.length);
      if (missing.length) {
        // One calm fix listing the skills, instead of one line per skill.
        const list = missing.length === 1 ? missing[0] : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]}`;
        fixes.push({
          part: "relevance",
          message: `Employers hiring for ${input.roleLabel ?? "your target role"} often ask for ${list}. Add the ones you've used to your vault; the rest are good ones to learn.`,
          points: round1(25 - earned),
        });
      }
      parts.push({ key: "relevance", label: "Fit for your target role", max: 25, earned, lines: [{ label: `In-demand skills you have (${top.length - missing.length} of ${top.length})`, max: 25, earned }] });
    }
  }

  fixes.sort((a, b) => b.points - a.points);
  const total = Math.round(parts.reduce((s, p) => s + p.earned, 0));
  return { total, parts, fixes };
}
