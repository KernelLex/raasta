import { afterAll, describe, expect, it } from "vitest";
import { defaultRunDeps } from "@/lib/ai";
import { coldEmailDocSchema, coverLetterDocSchema, LIMITS, linkedinNoteDocSchema, wordCount } from "@/lib/letters/core";
import { generateLetters, saveLetterEdit } from "@/lib/letters/store";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { saveVaultDraft } from "@/lib/vault/store";
import { FIXTURES } from "../fixtures/resumes/truth";
import { admin, createTestUser, deleteTestUsers } from "./helpers";

/** Phase 8 acceptance (BUILD.md §17): outputs pass the provenance check and the length limits. */
afterAll(deleteTestUsers);

describe("letters", () => {
  it("edits: limits enforced, re-checked, and owner-only", async () => {
    const u = await createTestUser("letters-edit");
    const other = await createTestUser("letters-other");
    await saveVaultDraft(u.client, vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth));
    const { data: job } = await admin.from("jobs").select("id").eq("is_active", true).is("added_by", null).limit(1).single();
    const { data: row } = await admin
      .from("generated_docs")
      .insert({ user_id: u.id, job_id: job!.id, type: "cover_letter", content: { version: 1, tone: "warm", resumeVersionId: null, name: "T", greeting: "Dear Hiring Team,", paragraphs: ["One.", "Two.", "Three."], sign_off: "Thanks,", issues: [], approved: false, edited: false } })
      .select("id")
      .single();
    await expect(saveLetterEdit(u.client, u.id, row!.id, { paragraphs: [`${Array(260).fill("word").join(" ")}.`] })).rejects.toThrow(/under 250 words/);
    const saved = await saveLetterEdit(u.client, u.id, row!.id, { paragraphs: ["I led a team that grew revenue by 87%.", "Two."] });
    expect(saved).toMatchObject({ approved: true, edited: true });
    expect((saved as { issues: { reasons: string[] }[] }).issues[0].reasons.join(" ")).toMatch(/87/);
    await expect(saveLetterEdit(other.client, other.id, row!.id, { paragraphs: ["Hijack."] })).rejects.toThrow(/isn't available/);
  });

  it.runIf(process.env.RUN_LIVE_AI === "1")("live: cover letter, cold email and note pass the vault check and the limits", async () => {
    const u = await createTestUser("letters-live");
    await saveVaultDraft(u.client, vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth));
    const { data: job } = await admin.from("jobs").select("id").eq("is_active", true).is("added_by", null).not("req", "is", null).ilike("title", "%engineer%").limit(1).single();

    const [clId] = await generateLetters(admin, { userId: u.id, jobId: job!.id, kind: "cover_letter", tone: "warm" }, defaultRunDeps());
    const [emailId, noteId] = await generateLetters(admin, { userId: u.id, jobId: job!.id, kind: "outreach", tone: "direct", noteLimit: 300 }, defaultRunDeps());
    const rows = (await admin.from("generated_docs").select("id, content").in("id", [clId, emailId, noteId])).data!;
    const get = (id: string) => rows.find((r) => r.id === id)!.content;

    const cl = coverLetterDocSchema.parse(get(clId));
    expect(wordCount(cl.paragraphs.join(" "))).toBeLessThanOrEqual(LIMITS.coverWords);
    expect(cl.paragraphs.length).toBeGreaterThanOrEqual(2);
    expect(cl.issues).toEqual([]);
    const email = coldEmailDocSchema.parse(get(emailId));
    expect(wordCount(email.body)).toBeLessThanOrEqual(LIMITS.emailWords);
    expect(email.subject.length).toBeLessThanOrEqual(LIMITS.subjectChars);
    expect(email.issues).toEqual([]);
    const note = linkedinNoteDocSchema.parse(get(noteId));
    expect(note.note.length).toBeLessThanOrEqual(300);
    expect(note.issues).toEqual([]);
    console.log("cover letter words:", wordCount(cl.paragraphs.join(" ")), "| email words:", wordCount(email.body), "| note chars:", note.note.length);
  });
});
