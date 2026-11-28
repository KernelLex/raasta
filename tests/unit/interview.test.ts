import { describe, expect, it, vi } from "vitest";
import type { RunDeps } from "@/lib/ai/run";
import { groundIntel, runCompanyIntel, type IntelFact } from "@/lib/ai/tasks/company-intel";
import { runInterviewFeedback } from "@/lib/ai/tasks/interview-feedback";
import { groundPrep, runInterviewPrep, type PrepRaw } from "@/lib/ai/tasks/interview-prep";
import { buildIdMap } from "@/lib/ai/tasks/tailor";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

/** Phase 10 (BUILD.md §14/E3): every intel claim cited; STAR stories cite vault bullets; practice stays truthful. */
const vault = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === "intern")!.truth);
for (const x of [...vault.experiences, ...vault.projects]) {
  x.id = crypto.randomUUID();
  for (const b of x.bullets) b.id = crypto.randomUUID();
}
const ids = buildIdMap(vault);
const firstBullet = vault.experiences[0]?.bullets[0] ?? vault.projects[0].bullets[0];
const firstRef = ids.toShort.get(firstBullet.id!)!;
const job = { title: "Backend Developer", company: "Synthetic Fintech", description: "Java and Spring Boot.", req: { must_have_skills: ["Java"] } };
const deps = (provider: ProviderCall): RunDeps => ({ checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 });
const reply = (output: unknown, sources?: { url: string; title: string }[]) => vi.fn<ProviderCall>(async (route) => ({ text: JSON.stringify(output), model: route.model, usage: emptyUsage(), stopReason: "end_turn", sources }));

describe("company intel", () => {
  const facts: IntelFact[] = [
    { section: "overview", text: "Builds payment tools for small shops.", date: "", urls: ["https://synthetic.example/about/"] },
    { section: "news", text: "Raised a Series B.", date: "Mar 2026", urls: ["https://news.example/series-b", "https://invented.example"] },
    { section: "risks", text: "Laid off 10% of staff.", date: "", urls: ["https://not-in-results.example"] },
  ];
  const sources = [{ url: "https://synthetic.example/about", title: "About" }, { url: "https://news.example/series-b", title: "News" }];

  it("every fact keeps only citations from the search results; uncited facts are dropped", () => {
    const g = groundIntel(facts, sources);
    expect(g.map((f) => f.section)).toEqual(["overview", "news"]);
    expect(g[0].urls).toEqual(["https://synthetic.example/about"]);
    expect(g[1].urls).toEqual(["https://news.example/series-b"]);
  });

  it("the search sees only the company, role and country", async () => {
    const provider = reply({ facts }, sources);
    const r = await runCompanyIntel({ company: "Synthetic Fintech", domain: "synthetic.example", title: "Backend Developer", country: "IN" }, null, deps(provider));
    expect(provider.mock.calls[0][1].messages[0].content).toBe("Company: Synthetic Fintech (synthetic.example)\nRole they're applying for: Backend Developer\nCountry: IN");
    expect(r.facts).toHaveLength(2);
    expect(r.citations.map((c) => c.url)).toEqual(sources.map((s) => s.url));
  });
});

describe("interview prep", () => {
  const intel: IntelFact[] = [{ section: "interview", text: "Two technical rounds and a culture chat.", date: "", urls: ["https://reviews.example/x"] }];
  const raw: PrepRaw = {
    rounds: [{ name: "Technical screen", what: "Java basics" }],
    questions: [
      { category: "technical", question: "How does Spring Boot auto-configuration work?", why: "Spring Boot", based_on: [] },
      { category: "company", question: "Why do you want two technical rounds?", why: "Their process", based_on: ["F1"] },
      { category: "company", question: "What do you think of their IPO?", why: "made up", based_on: ["F9"] },
    ],
    topics: [{ topic: "REST APIs", requirement: "Backend services" }],
    stories: [
      { title: "Grounded", fits: "Tell me about a project", situation: "s", task: "t", action: "a", result: "r", sources: [firstRef.toLowerCase()] },
      { title: "Invented", fits: "x", situation: "s", task: "t", action: "a", result: "r", sources: ["E9.B9"] },
      { title: "Inflated", fits: "x", situation: "s", task: "t", action: "I scaled it to 90000 users with Kubernetes.", result: "r", sources: [firstRef] },
    ],
  };

  it("STAR stories cite real vault bullet ids; stories without one are dropped; inflated ones flagged", () => {
    const p = groundPrep(raw, vault, ids, intel);
    expect(p.stories.map((s) => s.title)).toEqual(["Grounded", "Inflated"]);
    expect(p.stories[0].source_ids).toEqual([firstBullet.id]);
    expect(p.stories[0].sources[0].text).toBe(firstBullet.text);
    expect(p.stories[0].issues).toEqual([]);
    expect(p.stories[1].issues[0].reasons.join(" ")).toMatch(/90000|Kubernetes/);
  });

  it("company questions only from cited intel", () => {
    const p = groundPrep(raw, vault, ids, intel);
    expect(p.questions.map((q) => q.question)).toEqual(["How does Spring Boot auto-configuration work?", "Why do you want two technical rounds?"]);
    expect(p.questions[1].citations).toEqual(["https://reviews.example/x"]);
    expect(groundPrep(raw, vault, ids, []).questions.filter((q) => q.category === "company")).toEqual([]);
  });

  it("the vault goes in the cached system prompt without contact details", async () => {
    const provider = reply(raw);
    await runInterviewPrep({ vault, job, intel }, "u1", deps(provider));
    const req = provider.mock.calls[0][1];
    expect(req.cacheSystem).toBe(true);
    expect(req.system).toContain(firstBullet.text);
    for (const pii of [vault.basics.email, vault.basics.phone].filter(Boolean)) expect(JSON.stringify(req)).not.toContain(pii);
    expect(req.messages[0].content).toContain("F1 [interview] Two technical rounds");
  });
});

describe("practice feedback", () => {
  const base = { scores: { structure: 3, specificity: 2, relevance: 4 }, went_well: ["Clear start"], improve: ["Add a result"], sources: [firstRef] };

  it("a better version may use facts from the vault or from the answer, nothing else", async () => {
    const ok = await runInterviewFeedback({ vault, question: "Tell me about a project.", answer: "I built a library app used by 40 classmates.", job }, "u1", deps(reply({ ...base, better: "I built a library app used by 40 classmates." })));
    expect(ok.feedback.issues).toEqual([]);
    expect(ok.feedback.source_ids).toEqual([firstBullet.id]);
    const bad = await runInterviewFeedback({ vault, question: "Tell me about a project.", answer: "I built a library app.", job }, "u1", deps(reply({ ...base, better: "I built a library app used by 5000 people on AWS Lambda." })));
    expect(bad.feedback.issues[0].reasons.join(" ")).toMatch(/5000|Lambda|AWS/);
  });
});
