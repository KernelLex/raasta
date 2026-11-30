import type { RunDeps } from "@/lib/ai/run";
import { runRecruiterCritique, type Critique } from "@/lib/ai/tasks/recruiter-critique";
import { buildIdMap, runApplyFixes, runTailor, runTrim, tailorUserMessage, vaultForPrompt, type TailorJob } from "@/lib/ai/tasks/tailor";
import { atsScore, type AtsResult } from "@/lib/scoring/ats-score";
import type { ParseabilityFlags } from "@/lib/scoring/resume-score";
import type { VaultDraft } from "@/lib/vault/draft";
import { assembleDoc, deterministicTrimStep, docToPromptJson, selectionFromDoc } from "./assemble";
import { masterResume, resumeToText } from "./master";
import { checkProvenance } from "./provenance";
import { lastPageFill, pageCount, renderDocx, renderPdf, selfTestPdf } from "./render";
import { unverifiedKeys, type Provenance, type ResumeDoc, type TemplateName } from "./schema";
import { selectCandidates } from "./select";
import { vaultSkills } from "@/lib/vault/skills";

/**
 * The tailor pipeline (BUILD.md §10.3). Pure orchestration: the Inngest function and the eval both call it.
 * Nothing invented reaches "ok": every version goes through checkProvenance() before it's kept.
 */
export type TailorInput = {
  userId: string;
  vault: VaultDraft; // with ids
  job: TailorJob & { skills?: string[] };
  template: TemplateName;
  pinned?: string[];
  excluded?: string[];
  masterParseability: ParseabilityFlags | null;
};

export type TailorResult = {
  doc: ResumeDoc;
  provenance: Provenance;
  removed: string[];
  pdf: Uint8Array;
  docx: Uint8Array;
  pages: number;
  selfTest: { ok: boolean; problems: string[] };
  atsBefore: AtsResult;
  atsAfter: AtsResult;
  critique: Critique | null;
  fixesApplied: boolean;
  missingRequirements: string[];
  suggestion: string | null;
  costUsd: number;
};

const MAX_AI_TRIMS = 3;

export async function runTailorPipeline(input: TailorInput, deps: { run: RunDeps; progress?: (pct: number, msg: string) => Promise<void> }): Promise<TailorResult> {
  const progress = deps.progress ?? (async () => {});
  const { vault, job, template, userId } = input;
  let cost = 0;

  await progress(10, "Picking your most relevant experience…");
  let sel = selectCandidates(vault, { title: job.title, req: job.req }, { pinned: input.pinned, excluded: input.excluded, template });
  const ids = buildIdMap(vault);
  const vaultText = vaultForPrompt(vault, ids);
  const constraints = `one A4 page (${template} template); India/US/UK conventions: no photo, no date of birth, no marital status${vault.experiences.length === 0 ? "; fresher: education and projects matter most" : ""}`;

  await progress(25, "Rewriting your points for this job…");
  const tailored = await runTailor(vaultText, tailorUserMessage(job, { experiences: sel.experiences, projects: sel.projects }, ids, constraints), userId, deps.run);
  cost += tailored.costUsd;
  const missingRequirements = tailored.output.missing_requirements;
  let checked = checkProvenance(assembleDoc(tailored.output, vault, sel, ids), vault);
  const removed = [...checked.removed];

  // ── One page ──
  await progress(45, "Fitting it on one page…");
  let pdf = await renderPdf(checked.doc, template);
  let pages = await pageCount(pdf);
  for (let i = 0; i < MAX_AI_TRIMS && pages > 1; i++) {
    sel = selectionFromDoc(checked.doc, sel);
    const trimmed = await runTrim(vaultText, docToPromptJson(checked.doc, ids), `${pages} pages`, userId, deps.run);
    cost += trimmed.costUsd;
    checked = checkProvenance(assembleDoc(trimmed.output, vault, sel, ids), vault);
    removed.push(...checked.removed);
    pdf = await renderPdf(checked.doc, template);
    pages = await pageCount(pdf);
  }
  while (pages > 1) {
    const next = deterministicTrimStep(checked.doc);
    if (!next) break;
    checked = checkProvenance(next, vault);
    pdf = await renderPdf(checked.doc, template);
    pages = await pageCount(pdf);
  }

  await progress(60, "Checking it reads cleanly…");
  let selfTest = await selfTestPdf(pdf, checked.doc);
  const shownSkills = vaultSkills(vault).shown;
  const atsBefore = atsScore(masterResume(vault), job, { parseability: input.masterParseability, vaultSkills: shownSkills });
  let atsAfter = atsScore(checked.doc, job, { vaultSkills: shownSkills });

  // ── Recruiter critique → fix pass ──
  await progress(70, "Getting a recruiter's view…");
  let critique: Critique | null = null;
  let fixesApplied = false;
  try {
    const c = await runRecruiterCritique(
      { resumeText: resumeToText(checked.doc, { includeContact: false }), title: job.title, company: job.company, country: job.country ?? "India", req: job.req },
      userId,
      deps.run,
    );
    cost += c.costUsd;
    critique = c.output;
  } catch {
    critique = null; // critique is advice; the resume is still usable without it
  }

  const actionable = critique?.issues.filter((i) => i.severity !== "low") ?? [];
  if (actionable.length) {
    await progress(82, "Applying the recruiter's fixes…");
    const fixed = await runApplyFixes(vaultText, docToPromptJson(checked.doc, ids), actionable.map((i) => `- [${i.target_id}] (${i.severity}) ${i.problem} → ${i.fix}`).join("\n"), userId, deps.run);
    cost += fixed.costUsd;
    let candidate = checkProvenance(assembleDoc(fixed.output, vault, selectionFromDoc(checked.doc, sel), ids), vault);
    let candidatePdf = await renderPdf(candidate.doc, template);
    let candidatePages = await pageCount(candidatePdf);
    while (candidatePages > 1) {
      const next = deterministicTrimStep(candidate.doc);
      if (!next) break;
      candidate = checkProvenance(next, vault);
      candidatePdf = await renderPdf(candidate.doc, template);
      candidatePages = await pageCount(candidatePdf);
    }
    const candidateAts = atsScore(candidate.doc, job, { vaultSkills: shownSkills });
    const candidateTest = await selfTestPdf(candidatePdf, candidate.doc);
    // Keep the fixes only if they don't make things worse.
    if (candidatePages === 1 && candidateTest.ok && candidateAts.total >= atsAfter.total - 2 && unverifiedKeys(candidate.provenance).length <= unverifiedKeys(checked.provenance).length) {
      checked = candidate;
      pdf = candidatePdf;
      pages = candidatePages;
      atsAfter = candidateAts;
      selfTest = candidateTest;
      removed.push(...candidate.removed);
      fixesApplied = true;
    }
  }

  await progress(92, "Making the Word version…");
  const docx = await renderDocx(checked.doc, template);
  const usedProjects = new Set(checked.doc.projects.map((p) => p.id));
  const spare = vault.projects.find((p) => p.id && !usedProjects.has(p.id) && !(input.excluded ?? []).includes(p.id));
  const suggestion = pages === 1 && spare && (await lastPageFill(pdf)) < 0.75 ? `There's room for one more project. "${spare.name}" could fit.` : null;

  return {
    doc: checked.doc,
    provenance: checked.provenance,
    removed: [...new Set(removed)],
    pdf,
    docx,
    pages,
    selfTest,
    atsBefore,
    atsAfter,
    critique,
    fixesApplied,
    missingRequirements,
    suggestion,
    costUsd: Math.round(cost * 1e6) / 1e6,
  };
}
