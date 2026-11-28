import { z } from "zod";
import type { RunDeps } from "../run";
import { runAI } from "../run";

/**
 * market_pulse (BUILD.md §8.1, §13): hiring-trend summary + in-demand skills for (role, country),
 * from live web research. Grok + web/X search when enabled; Claude + web_search otherwise (D-003).
 * Cached 7 days per (role, country) and shared by all users. Never contains user data.
 */
export const marketPulseSchema = z.object({
  summary: z.string(),
  hiring_trend: z.enum(["growing", "steady", "slowing", "unknown"]),
  top_skills: z.array(z.object({ skill: z.string(), source_url: z.string() })).max(15),
  typical_pay: z.object({ text: z.string(), source_url: z.string() }),
  citations: z.array(z.object({ url: z.string(), title: z.string() })).max(12),
});
export type MarketPulse = z.infer<typeof marketPulseSchema>;

export const MARKET_PULSE_SYSTEM = `You research the current job market for one role in one country, for job seekers.
Use web search (and X search if available). Use at least 2–3 DIFFERENT sources: job boards and their listings, salary sites, job-market reports, recent hiring news (last 12 months).

Return:
- summary: 2–3 plain sentences on hiring for this role in this country right now.
- hiring_trend: growing, steady, slowing, or unknown if the sources don't say.
- top_skills: up to 12 SPECIFIC named skills employers ask for most, most common first: languages, frameworks, tools, platforms (e.g. "Java", "React", "SQL", "Docker", "AWS"). Never broad areas like "Cloud", "Backend development" or "AI/ML". source_url = the page that supports it.
- typical_pay: a typical pay range as published (keep the source's currency and wording, e.g. "6–12 LPA for freshers"), with its source_url. If no source gives pay, use "" for both.
- citations: every page you relied on (url + title).

Every URL must come from your search results. Never invent a URL, a number or a skill. Say "unknown" rather than guess.`;

export function pulseKey(role: string, country: string) {
  return `${role.trim().toLowerCase().replace(/\s+/g, " ")}|${country.toUpperCase()}`;
}

/** Keeps only URLs that came back from web search; drops pay without a real source. */
export function groundPulse(p: MarketPulse, sources: { url: string; title: string }[]): MarketPulse {
  const allowed = new Set(sources.map((s) => s.url));
  const ok = (u: string) => allowed.has(u);
  return {
    ...p,
    top_skills: p.top_skills.map((s) => ({ skill: s.skill, source_url: ok(s.source_url) ? s.source_url : "" })),
    typical_pay: p.typical_pay.text && ok(p.typical_pay.source_url) ? p.typical_pay : { text: "", source_url: "" },
    citations: p.citations.filter((c) => ok(c.url)),
  };
}

export async function runMarketPulse(role: string, country: string, deps: RunDeps) {
  const res = await runAI(
    {
      task: "market_pulse",
      userId: null, // shared cache, system cost
      schema: marketPulseSchema,
      request: {
        system: MARKET_PULSE_SYSTEM,
        country,
        messages: [{ role: "user", content: `Role: ${role}\nCountry: ${country}` }],
      },
    },
    deps,
  );
  return { pulse: groundPulse(res.output, res.sources), costUsd: res.costUsd, sources: res.sources };
}
