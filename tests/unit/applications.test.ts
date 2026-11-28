import { describe, expect, it, vi } from "vitest";
import { classifyQuestion, isSensitiveQuestion } from "@/lib/applications/questions";
import type { RunDeps } from "@/lib/ai/run";
import { runApplicationAnswers, SensitiveQuestionError } from "@/lib/ai/tasks/application-answers";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { classifyJobUrl } from "@/lib/jobs/external-url";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

/** BUILD.md §12.1/§20: EEO-type questions are never auto-answered. */
const SENSITIVE = [
  "Voluntary Self-Identification: Gender",
  "What is your race / ethnicity?",
  "Do you have a disability or chronic condition (now or in the past)?",
  "Protected veteran status",
  "Please state your date of birth",
  "Marital status",
  "Have you ever been convicted of a criminal offence?",
  "I hereby certify that the information provided is true",
  "Which caste category do you belong to?",
  "What are your preferred pronouns?",
  "Equal Employment Opportunity survey (optional)",
  "Religion",
];

describe("question classification", () => {
  it.each(SENSITIVE)("never answers: %s", (q) => expect(isSensitiveQuestion(q)).toBe(true));

  it.each([
    ["What is your notice period?", "notice_period"],
    ["Expected CTC (LPA)", "expected_pay"],
    ["What is your current CTC?", "current_pay"],
    ["Will you now or in the future require visa sponsorship?", "work_authorization"],
    ["Are you willing to relocate to Bengaluru?", "relocation"],
    ["When can you start?", "earliest_start"],
    ["LinkedIn profile URL", "links"],
  ])("answers only from your own standard answers: %s", (q, key) => expect(classifyQuestion(q)).toEqual({ kind: "standard", key }));

  it.each(["Why do you want to work at Razorpay?", "Tell us about a challenging project.", "Why this role?"])("AI may draft: %s", (q) =>
    expect(classifyQuestion(q)).toEqual({ kind: "open" }),
  );
});

describe("runApplicationAnswers", () => {
  const vault = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
  const job = { title: "Backend Developer", company: "Synthetic Fintech", description: "Java and Spring Boot.", req: null };

  it("refuses sensitive questions before any AI call", async () => {
    const provider = vi.fn<ProviderCall>();
    const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };
    await expect(runApplicationAnswers({ vault, job, questions: ["Why us?", "What is your gender?"] }, "u1", deps)).rejects.toBeInstanceOf(SensitiveQuestionError);
    expect(provider).not.toHaveBeenCalled();
  });

  it("flags answers that mention numbers or tools not in the vault, and leaves contact details out of the prompt", async () => {
    const reply = { answers: [{ question: "q1", answer: "I built REST APIs in Spring Boot used by 40 analysts." }, { question: "q2", answer: "I scaled a Kubernetes cluster to 500 nodes." }] };
    const provider = vi.fn<ProviderCall>(async (route) => ({ text: JSON.stringify(reply), model: route.model, usage: emptyUsage(), stopReason: "end_turn" }));
    const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };
    const r = await runApplicationAnswers({ vault, job, questions: ["Why this role?", "A project you're proud of?"] }, "u1", deps);
    expect(r.answers[0].status).toBe("ok");
    expect(r.answers[1].status).toBe("check");
    expect(r.answers[1].reasons.join(" ")).toMatch(/500|Kubernetes/);
    expect(provider.mock.calls[0][1].system).not.toContain(vault.basics.email);
  });
});

describe("job links (BUILD.md §9.6)", () => {
  it.each([
    ["https://boards.greenhouse.io/stripe/jobs/7123456", { kind: "ats", ats: "greenhouse", token: "stripe", jobId: "7123456" }],
    ["https://job-boards.greenhouse.io/databricks/jobs/8012345?gh_src=x", { kind: "ats", ats: "greenhouse", token: "databricks", jobId: "8012345" }],
    ["https://jobs.lever.co/meesho/5a1b2c3d-1111-2222-3333-444455556666", { kind: "ats", ats: "lever", token: "meesho", jobId: "5a1b2c3d-1111-2222-3333-444455556666" }],
    ["https://jobs.ashbyhq.com/sarvam/0f1e2d3c-aaaa-bbbb-cccc-ddddeeeeffff", { kind: "ats", ats: "ashby", token: "sarvam", jobId: "0f1e2d3c-aaaa-bbbb-cccc-ddddeeeeffff" }],
    ["https://careers.example.com/jobs/42", { kind: "web" }],
    ["https://www.linkedin.com/jobs/view/123", { kind: "banned" }],
    ["https://in.indeed.com/viewjob?jk=1", { kind: "banned" }],
    ["https://www.naukri.com/job-listings-1", { kind: "banned" }],
    ["not a url", { kind: "invalid" }],
  ])("%s", (url, want) => expect(classifyJobUrl(url)).toEqual(want));
});
