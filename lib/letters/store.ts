import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RunDeps } from "@/lib/ai/run";
import { runColdEmail } from "@/lib/ai/tasks/cold-email";
import { runCoverLetter } from "@/lib/ai/tasks/cover-letter";
import { runLinkedinNote } from "@/lib/ai/tasks/linkedin-note";
import { companyKey } from "@/lib/jobs/text";
import { masterResume } from "@/lib/resume/master";
import { buildVaultIndex } from "@/lib/resume/provenance";
import { loadVersion } from "@/lib/resume/versions";
import type { Database, Json } from "@/lib/supabase/database.types";
import { loadConfirmedVault, loadVaultDraft } from "@/lib/vault/store";
import {
  checkParts,
  coldEmailDocSchema,
  coverLetterDocSchema,
  LIMITS,
  linkedinNoteDocSchema,
  wordCount,
  type ColdEmailDoc,
  type CoverLetterDoc,
  type LinkedinNoteDoc,
  type Tone,
} from "./core";
import type { LetterHeader } from "./render";
import { formatDate } from "@/lib/format/date";

/**
 * Letters for one job (BUILD.md §14/E1), stored in generated_docs (one current row per user + job + type).
 * Generation runs in Inngest with the secret key; edits go through the user's RLS client. Every query is
 * scoped to userId.
 */
type Db = SupabaseClient<Database>;
export type LetterKind = "cover_letter" | "outreach";
export type LetterType = "cover_letter" | "cold_email" | "linkedin_note";

export class LetterError extends Error {
  constructor(readonly userMessage: string) {
    super(userMessage);
    this.name = "LetterError";
  }
}

async function upsertDoc(db: Db, userId: string, jobId: string, type: LetterType, content: unknown): Promise<string> {
  const { data: prev } = await db.from("generated_docs").select("id").eq("user_id", userId).eq("job_id", jobId).eq("type", type).order("created_at", { ascending: false }).limit(1).maybeSingle();
  const res = prev
    ? await db.from("generated_docs").update({ content: content as Json }).eq("id", prev.id).eq("user_id", userId).select("id").single()
    : await db.from("generated_docs").insert({ user_id: userId, job_id: jobId, type, content: content as Json }).select("id").single();
  if (res.error || !res.data) throw new Error(`save ${type}: ${res.error?.message}`);
  return res.data.id;
}

/** Writes a cover letter, or a cold email + LinkedIn note, for one job. Returns the ids written. */
export async function generateLetters(admin: Db, input: { userId: string; jobId: string; kind: LetterKind; tone: Tone; noteLimit?: number }, run: RunDeps): Promise<string[]> {
  const { userId, jobId } = input;
  const { data: job } = await admin.from("jobs").select("id, title, company, description, req").eq("id", jobId).or(`added_by.is.null,added_by.eq.${userId}`).maybeSingle();
  if (!job) throw new LetterError("That job isn't available any more.");
  const vault = await loadConfirmedVault(admin, userId);
  if (vault.experiences.length + vault.projects.length === 0) throw new LetterError("Add some experience or projects to your vault first.");

  // The tailored resume for this job when there is one, else the master resume from the vault.
  const { data: v } = await admin.from("resume_versions").select("id").eq("user_id", userId).eq("job_id", jobId).eq("status", "ready").order("created_at", { ascending: false }).limit(1).maybeSingle();
  const version = v ? await loadVersion(admin, v.id) : null;
  const resume = version?.doc && version.userId === userId ? version.doc : masterResume(vault);

  if (input.kind === "cover_letter") {
    const { data: intel } = await admin.from("company_intel").select("brief, fetched_at").eq("company_key", companyKey(job.company)).maybeSingle();
    const brief = intel?.brief ? JSON.stringify(intel.brief).slice(0, 3000) : null;
    const { letter, issues } = await runCoverLetter({ vault, resume, job, tone: input.tone, intel: brief }, userId, run);
    const doc: CoverLetterDoc = { version: 1, tone: input.tone, resumeVersionId: version?.id ?? null, name: vault.basics.full_name, ...letter, issues, approved: false, edited: false };
    return [await upsertDoc(admin, userId, jobId, "cover_letter", doc)];
  }

  const limit = Math.min(LIMITS.noteCharsMax, Math.max(LIMITS.noteCharsMin, input.noteLimit ?? LIMITS.noteChars));
  const [email, note] = await Promise.all([runColdEmail({ vault, resume, job, tone: input.tone }, userId, run), runLinkedinNote({ vault, resume, job, tone: input.tone, limit }, userId, run)]);
  const emailDoc: ColdEmailDoc = { version: 1, tone: input.tone, subject: email.email.subject, body: email.email.body, issues: email.issues, approved: false };
  const noteDoc: LinkedinNoteDoc = { version: 1, tone: input.tone, note: note.note, limit, issues: note.issues, approved: false };
  return [await upsertDoc(admin, userId, jobId, "cold_email", emailDoc), await upsertDoc(admin, userId, jobId, "linkedin_note", noteDoc)];
}

/**
 * The user's own edit: limits are enforced (the save is refused when over), the vault check runs again, and the
 * edit counts as approved (as with resume bullets, D-014).
 */
export async function saveLetterEdit(db: Db, userId: string, docId: string, edit: { paragraphs?: string[]; greeting?: string; sign_off?: string; subject?: string; body?: string; note?: string }) {
  const { data: row } = await db.from("generated_docs").select("id, type, content").eq("id", docId).eq("user_id", userId).maybeSingle();
  if (!row) throw new LetterError("That letter isn't available.");
  const index = buildVaultIndex(await loadConfirmedVault(db, userId));

  let content: CoverLetterDoc | ColdEmailDoc | LinkedinNoteDoc;
  if (row.type === "cover_letter") {
    const d = coverLetterDocSchema.parse(row.content);
    const paragraphs = (edit.paragraphs ?? d.paragraphs).map((p) => p.trim()).filter(Boolean);
    const words = wordCount(paragraphs.join(" "));
    if (!paragraphs.length) throw new LetterError("The letter is empty.");
    if (words > LIMITS.coverWords) throw new LetterError(`Keep it under ${LIMITS.coverWords} words (it's ${words} now).`);
    content = { ...d, paragraphs, greeting: edit.greeting?.trim() || d.greeting, sign_off: edit.sign_off?.trim() || d.sign_off, issues: checkParts(paragraphs.map((text, i) => ({ part: `Paragraph ${i + 1}`, text })), index), approved: true, edited: true };
  } else if (row.type === "cold_email") {
    const d = coldEmailDocSchema.parse(row.content);
    const subject = (edit.subject ?? d.subject).trim();
    const body = (edit.body ?? d.body).trim();
    if (subject.length > LIMITS.subjectChars) throw new LetterError(`Keep the subject under ${LIMITS.subjectChars} characters.`);
    if (wordCount(body) > LIMITS.emailWords) throw new LetterError(`Keep the email under ${LIMITS.emailWords} words (it's ${wordCount(body)} now).`);
    content = { ...d, subject, body, issues: checkParts([{ part: "Email", text: body }], index), approved: true };
  } else if (row.type === "linkedin_note") {
    const d = linkedinNoteDocSchema.parse(row.content);
    const note = (edit.note ?? d.note).trim();
    if (note.length > d.limit) throw new LetterError(`Keep the note under ${d.limit} characters (it's ${note.length} now).`);
    content = { ...d, note, issues: checkParts([{ part: "Note", text: note }], index), approved: true };
  } else throw new LetterError("That isn't a letter.");

  const { error } = await db.from("generated_docs").update({ content: content as unknown as Json }).eq("id", docId).eq("user_id", userId);
  if (error) throw new Error(`save letter: ${error.message}`);
  return content;
}

/** "It's true": the user confirms the flagged facts are real. */
export async function approveLetter(db: Db, userId: string, docId: string) {
  const { data: row } = await db.from("generated_docs").select("content, type").eq("id", docId).eq("user_id", userId).maybeSingle();
  if (!row || !["cover_letter", "cold_email", "linkedin_note"].includes(row.type)) throw new LetterError("That letter isn't available.");
  await db.from("generated_docs").update({ content: { ...(row.content as object), approved: true } as Json }).eq("id", docId).eq("user_id", userId);
}

/** Header for the cover letter file: name, contact line, date, role. */
export async function letterHeader(db: Db, userId: string, jobId: string | null, doc: CoverLetterDoc): Promise<LetterHeader> {
  const [vault, job] = await Promise.all([loadVaultDraft(db, userId), jobId ? db.from("jobs").select("title, company").eq("id", jobId).maybeSingle() : Promise.resolve({ data: null })]);
  const b = vault.basics;
  return {
    name: doc.name || b.full_name,
    contact: [b.email, b.phone, b.location].filter(Boolean).join(" · "),
    date: formatDate(new Date(), { day: "numeric", month: "long", year: "numeric" }), // India date, not the server's UTC date
    company: job.data?.company ?? "",
    title: job.data?.title ?? "",
  };
}
