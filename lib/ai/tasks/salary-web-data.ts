import { z } from "zod";
import { toYearly, type SalaryPoint } from "@/lib/salary/core";
import type { RunDeps } from "../run";
import { runAI } from "../run";

/**
 * salary_web_data (BUILD.md §14/E2, step 4): published salary figures found by web search, used only when our
 * own data is thin. Every figure must come from a page in the search results (others are dropped) and is
 * labelled "web-sourced". The search sees only the role, place and level: no user data.
 */
export const salaryWebSchema = z.object({
  figures: z
    .array(
      z.object({
        low: z.number(),
        high: z.number(),
        currency: z.string(),
        period: z.enum(["year", "month", "hour"]),
        label: z.string(),
        url: z.string(),
      }),
    )
    .max(10),
});

export const SALARY_WEB_SYSTEM = `You find PUBLISHED salary figures for one job role in one place.
Search salary sites (e.g. AmbitionBox, PayScale, Levels.fyi), recent salary surveys and job-market reports. Prefer pages from the last 2 years.
For each figure you find: low and high in plain numbers of the stated currency per period (a single figure: low = high). "6–10 LPA" = low 600000, high 1000000, currency INR, period year. "₹50,000 a month" = 50000, month.
label: the page's name and what the figure is (e.g. "PayScale: Software Engineer, Bengaluru, entry level").
url: the page it came from. ONLY pages from your search results. Never invent or estimate a number; return fewer figures rather than guess. 3–8 figures is ideal.`;

/** Below this a yearly figure is a unit mistake (e.g. LPA written as plain 6). */
export const minYearly = (currency: string) => (currency === "INR" ? 50_000 : ["JPY", "KRW", "IDR", "VND"].includes(currency) ? 500_000 : 1_000);

const norm = (u: string) => u.replace(/#.*$/, "").replace(/\/+$/, "").replace(/^http:/, "https:").toLowerCase();

export function groundSalaryFigures(figures: z.infer<typeof salaryWebSchema>["figures"], sources: { url: string; title: string }[], currency: string): SalaryPoint[] {
  const allowed = new Set(sources.map((s) => norm(s.url)));
  return figures.flatMap((f) => {
    if (!allowed.has(norm(f.url)) || f.currency.toUpperCase() !== currency || f.low <= 0 || f.high < f.low) return [];
    const low = toYearly(f.low, f.period);
    const high = toYearly(f.high, f.period);
    if (!low || !high || low < minYearly(currency)) return []; // "6–10" with the units missed is not a salary
    return [{ low, high, currency, weight: 1, source: { kind: "web" as const, label: f.label.slice(0, 160), url: f.url } }];
  });
}

export async function runSalaryWebData(input: { role: string; place: string; country: string; seniority: string; currency: string }, userId: string | null, deps: RunDeps) {
  const res = await runAI(
    {
      task: "salary_web_data",
      userId,
      schema: salaryWebSchema,
      request: {
        system: SALARY_WEB_SYSTEM,
        country: input.country,
        messages: [{ role: "user", content: `Role: ${input.role}\nPlace: ${input.place}\nLevel: ${input.seniority || "any"}\nCurrency: ${input.currency}` }],
      },
    },
    deps,
  );
  return { points: groundSalaryFigures(res.output.figures, res.sources, input.currency), costUsd: res.costUsd };
}
