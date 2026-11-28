import { z } from "zod";
import { checkParts, fitChars, type LetterIssue } from "@/lib/letters/core";
import { buildVaultIndex } from "@/lib/resume/provenance";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import { UNTRUSTED_NOTE } from "../untrusted";
import { outreachPrompt, type OutreachInput } from "./cold-email";

/** linkedin_note (BUILD.md §14/E1): a connection request note under a character limit (default 300). */
export const linkedinNoteSchema = z.object({ note: z.string() });

export const linkedinNoteSystem = (limit: number) => `You write a LinkedIn connection request note from a job seeker to someone at a company where they're applying.
- Under ${Math.max(80, limit - 40)} characters (hard limit ${limit}). Start with "Hi," (no name; they add it).
- Mention the role, one concrete fact from the RESUME, and a light ask (to connect, or a quick question). No links, no emoji, no flattery, no invented facts.
${UNTRUSTED_NOTE}`;

export async function runLinkedinNote(input: OutreachInput & { limit: number }, userId: string, deps: RunDeps): Promise<{ note: string; issues: LetterIssue[]; costUsd: number }> {
  const index = buildVaultIndex(input.vault);
  const system = linkedinNoteSystem(input.limit);
  const base = outreachPrompt(input);
  const first = await runAI({ task: "linkedin_note", userId, schema: linkedinNoteSchema, request: { system, messages: [{ role: "user", content: base }] } }, deps);
  let note = first.output.note.trim();
  let costUsd = first.costUsd;
  let issues = checkParts([{ part: "Note", text: note }], index);
  if (issues.length || note.length > input.limit) {
    const fix = await runAI(
      {
        task: "linkedin_note",
        userId,
        schema: linkedinNoteSchema,
        request: {
          system,
          messages: [
            { role: "user", content: base },
            { role: "assistant", content: JSON.stringify({ note }) },
            { role: "user", content: `Please fix: ${[note.length > input.limit ? `it has ${note.length} characters; keep it under ${input.limit - 40}` : "", ...issues.flatMap((i) => i.reasons)].filter(Boolean).join("; ")}.` },
          ],
        },
      },
      deps,
    );
    costUsd += fix.costUsd;
    note = fix.output.note.trim();
  }
  note = fitChars(note, input.limit);
  issues = checkParts([{ part: "Note", text: note }], index);
  return { note, issues, costUsd };
}
