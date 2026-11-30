import { describe, expect, it, vi } from "vitest";
import type { RunDeps } from "@/lib/ai/run";
import { runColdEmail } from "@/lib/ai/tasks/cold-email";
import { runCoverLetter } from "@/lib/ai/tasks/cover-letter";
import { runLinkedinNote } from "@/lib/ai/tasks/linkedin-note";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { checkParts, fitChars, fitWords, LIMITS, letterReady, wordCount } from "@/lib/letters/core";
import { masterResume } from "@/lib/resume/master";
import { buildVaultIndex } from "@/lib/resume/provenance";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

/** Phase 8 (BUILD.md §14/E1): length limits enforced, nothing beyond the vault, contact details never sent. */
const vault = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
const resume = masterResume(vault);
const job = { title: "Backend Developer", company: "Synthetic Fintech", description: "Java, Spring Boot and PostgreSQL. Bengaluru.", req: null };
const words = (n: number, w = "word") => Array.from({ length: n }, () => w).join(" ");

function scripted(replies: unknown[]) {
  let i = 0;
  const provider = vi.fn<ProviderCall>(async (route) => ({ text: JSON.stringify(replies[Math.min(i++, replies.length - 1)]), model: route.model, usage: emptyUsage(), stopReason: "end_turn" }));
  const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };
  return { provider, deps };
}

describe("limits", () => {
  it("fitWords drops whole sentences until it fits; fitChars cuts at sentence or word boundaries", () => {
    const ps = [`${words(40)}. ${words(40)}.`, `${words(100)}. ${words(100)}.`, `${words(30)}.`];
    const out = fitWords(ps, 250);
    expect(wordCount(out.join(" "))).toBeLessThanOrEqual(250);
    expect(out.every((p) => p.endsWith("."))).toBe(true);
    expect(fitWords(["One two three."], 250)).toEqual(["One two three."]);
    expect(fitChars("Hi there. This is a note that keeps going for a while.", 20)).toBe("Hi there.");
    expect(fitChars("Averyveryverylongword and more words", 25)).toBe("Averyveryverylongword and");
  });

  it("keeps decimals and dotted names whole when trimming (no “CGPA of 8. 9”)", () => {
    const p = `I am a B.Tech student with a CGPA of 8.9 out of 10 who builds Node.js services. ${words(300)}.`;
    const [kept] = fitWords([p, "Short closing line."], 60);
    expect(kept).toBe("I am a B.Tech student with a CGPA of 8.9 out of 10 who builds Node.js services.");
    expect(fitChars("Scored 8.9 in B.Tech. Then more text that runs past the limit.", 25)).toBe("Scored 8.9 in B.Tech.");
  });

  it("the vault check flags numbers and tools that aren't in the vault", () => {
    const index = buildVaultIndex(vault);
    expect(checkParts([{ part: "P1", text: "I scaled a Kubernetes cluster to 900 nodes." }], index)[0].reasons.join(" ")).toMatch(/900|Kubernetes/);
    expect(letterReady({ issues: [{ part: "P1", reasons: ["x"] }], approved: false })).toBe(false);
    expect(letterReady({ issues: [{ part: "P1", reasons: ["x"] }], approved: true })).toBe(true);
  });
});

describe("cover letter", () => {
  const good = { greeting: "Dear Hiring Team,", paragraphs: ["I'd like to apply for the Backend Developer role.", "At college I built projects with Java.", "I'd welcome a chance to talk."], sign_off: "Best regards," };

  it("a letter that invents a number or runs long gets one fix round", async () => {
    const bad = { ...good, paragraphs: [good.paragraphs[0], "I cut latency by 73% for 4,000 users.", `${words(260)}.`] };
    const { provider, deps } = scripted([bad, good]);
    const r = await runCoverLetter({ vault, resume, job, tone: "warm" }, "u1", deps);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(r.issues).toEqual([]);
    expect(r.letter.paragraphs).toEqual(good.paragraphs);
    const fixMsg = provider.mock.calls[1][1].messages.at(-1)!.content;
    expect(fixMsg).toMatch(/73|4,000|words/);
    // Contact details never go to the model.
    const sent = JSON.stringify(provider.mock.calls[0][1]);
    for (const pii of [vault.basics.email, vault.basics.phone].filter(Boolean)) expect(sent).not.toContain(pii);
  });

  it("still too long after the fix: trimmed to 250 words in code", async () => {
    const long = { ...good, paragraphs: [`${words(120)}. ${words(10)}.`, `${words(120)}.`, `${words(40)}.`] };
    const { deps } = scripted([long, long]);
    const r = await runCoverLetter({ vault, resume, job, tone: "formal" }, "u1", deps);
    expect(wordCount(r.letter.paragraphs.join(" "))).toBeLessThanOrEqual(LIMITS.coverWords);
  });
});

describe("cold email and LinkedIn note", () => {
  it("email: ≤ 120 words, subject ≤ 80 characters", async () => {
    const { deps } = scripted([{ subject: `Backend Developer role ${words(30, "x")}`, body: `Hi,\n\n${words(200)}.\n\nThanks,` }]);
    const r = await runColdEmail({ vault, resume, job, tone: "direct" }, "u1", deps);
    expect(wordCount(r.email.body)).toBeLessThanOrEqual(LIMITS.emailWords);
    expect(r.email.subject.length).toBeLessThanOrEqual(LIMITS.subjectChars);
  });

  it("note: within the chosen character limit", async () => {
    const { provider, deps } = scripted([{ note: `Hi, ${words(80)}.` }, { note: `Hi, I'm applying for the Backend Developer role. ${words(60)}.` }]);
    const r = await runLinkedinNote({ vault, resume, job, tone: "warm", limit: 200 }, "u1", deps);
    expect(r.note.length).toBeLessThanOrEqual(200);
    expect(provider).toHaveBeenCalledTimes(2);
    expect(provider.mock.calls[0][1].system).toContain("hard limit 200");
  });
});
