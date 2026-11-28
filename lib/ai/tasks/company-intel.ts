import { z } from "zod";
import type { RunDeps } from "../run";
import { runAI } from "../run";

/**
 * company_intel (BUILD.md §14/E3, §8.5): a short, cited brief on a company for a job seeker. Grok (web + X) when
 * enabled; Claude + web search otherwise (D-003). Every fact must cite a page from the search results; facts
 * left without a citation are dropped. Cached 7 days per company and shared by all users. No user data.
 */
export const INTEL_SECTIONS = ["overview", "products", "size", "funding", "news", "risks", "stack", "hiring", "sentiment", "interview"] as const;
export type IntelSection = (typeof INTEL_SECTIONS)[number];
export const INTEL_LABEL: Record<IntelSection, string> = {
  overview: "What they do",
  products: "Products",
  size: "Size",
  funding: "Funding and revenue",
  news: "Recent news",
  risks: "Layoffs or hiring freezes",
  stack: "Tech they use",
  hiring: "Hiring",
  sentiment: "What employees say (anecdotal)",
  interview: "Interview process (as reported)",
};

export const intelSchema = z.object({
  facts: z
    .array(z.object({ section: z.enum(INTEL_SECTIONS), text: z.string(), date: z.string(), urls: z.array(z.string()).max(3) }))
    .max(30),
});
export type IntelFact = z.infer<typeof intelSchema>["facts"][number];
export type CompanyBrief = { company: string; facts: IntelFact[] };

export const INTEL_SYSTEM = `You research a company for a job seeker who is applying there. Use web search (and X search if available).
Cover, where you can find it: what they do, products, size, funding or revenue signals, news from the last 6 months, layoffs or hiring freezes, engineering/tech stack signals, recent hiring, employee sentiment (anecdotal), and the interview process as reported by candidates.
Return short facts (one sentence each, plain English). For each fact:
- section: which topic it belongs to.
- date: when it happened or was published (e.g. "Mar 2026"), or "" if not dated.
- urls: 1–3 pages from YOUR SEARCH RESULTS that support it. A fact without a supporting search result must be left out.
Never guess. If you find nothing for a topic, leave it out. 8–20 facts is ideal.`;

const norm = (u: string) => u.replace(/#.*$/, "").replace(/\/+$/, "").replace(/^http:/, "https:").toLowerCase();

/** Keeps only citations from the search results; facts left with none are dropped (every claim has a citation). */
export function groundIntel(facts: IntelFact[], sources: { url: string; title: string }[]): IntelFact[] {
  const allowed = new Map(sources.map((s) => [norm(s.url), s.url]));
  return facts.flatMap((f) => {
    const urls = [...new Set(f.urls.map((u) => allowed.get(norm(u))).filter((u): u is string => Boolean(u)))];
    return urls.length ? [{ ...f, text: f.text.trim(), urls }] : [];
  });
}

export async function runCompanyIntel(input: { company: string; domain: string | null; title: string; country: string }, userId: string | null, deps: RunDeps) {
  const res = await runAI(
    {
      task: "company_intel",
      userId,
      schema: intelSchema,
      request: {
        system: INTEL_SYSTEM,
        country: input.country,
        messages: [{ role: "user", content: `Company: ${input.company}${input.domain ? ` (${input.domain})` : ""}\nRole they're applying for: ${input.title}\nCountry: ${input.country}` }],
      },
    },
    deps,
  );
  const facts = groundIntel(res.output.facts, res.sources);
  const used = new Set(facts.flatMap((f) => f.urls.map(norm)));
  return { facts, citations: res.sources.filter((s) => used.has(norm(s.url))), costUsd: res.costUsd };
}
