import { z } from "zod";
import type { Preferences } from "@/lib/preferences/schema";
import type { VaultDraft } from "@/lib/vault/draft";
import type { RunDeps } from "../run";
import { runAI } from "../run";
import type { MarketPulse } from "./market-pulse";
import { vaultSkills } from "@/lib/vault/skills";

/**
 * career_fit v1 (BUILD.md §13): "jobs you can realistically get", from the vault + cached market pulses.
 * Pay only from pulse data with its source; gaps only as honest gaps (never advice to fake).
 */
export const careerFitSchema = z.object({
  roles: z
    .array(
      z.object({
        title: z.string(),
        seniority: z.enum(["intern", "entry", "mid", "senior", "lead"]),
        likelihood: z.enum(["high", "medium", "low"]),
        why: z.string(),
        gaps: z.array(z.string()).max(5),
        typical_pay: z.object({ text: z.string(), source_url: z.string() }),
      }),
    )
    .min(1)
    .max(6),
  next_step: z.string(),
});
export type CareerFit = z.infer<typeof careerFitSchema>;

export const CAREER_FIT_SYSTEM = `You tell a job seeker which roles they can realistically get now, based ONLY on their profile and the market data given.
- Suggest 3–5 roles: their target roles plus close alternatives their profile fits. Be honest: likelihood high / medium / low.
- why: one or two sentences that point to specific things in their profile.
- gaps: skills or experience the market asks for that the profile lacks. List them plainly; never suggest pretending to have them.
- typical_pay: copy a pay range ONLY from the MARKET data, with that pulse's source_url. If none fits, use "" for both.
- next_step: one concrete, encouraging sentence.
Keep it plain and kind. Never invent facts about the person.`;

export function careerFitInput(d: VaultDraft, prefs: Preferences, pulses: { role: string; pulse: MarketPulse }[]): string {
  const profile = [
    d.basics.headline && `Headline: ${d.basics.headline}`,
    `Target roles: ${prefs.target_titles.join(", ")}`,
    prefs.seniority && `Level they want: ${prefs.seniority}`,
    prefs.years_experience !== null && `Years of experience: ${prefs.years_experience}`,
    `Countries: ${prefs.countries.join(", ")}${prefs.cities.length ? ` (cities: ${prefs.cities.join(", ")})` : ""}`,
    `Skills: ${vaultSkills(d).shown.join(", ") || "none listed"}`,
    ...d.experiences.map((e) => `Role: ${e.title} at ${e.company} (${e.start || "?"} – ${e.is_current ? "now" : e.end || "?"}): ${e.bullets.map((b) => b.text).join(" | ")}`),
    ...d.projects.map((p) => `Project: ${p.name} [${p.tech.join(", ")}]: ${p.bullets.map((b) => b.text).join(" | ")}`),
    ...d.education.map((e) => `Education: ${e.degree} ${e.field}, ${e.institution} (${e.end || "?"})${e.grade ? `, ${e.grade}` : ""}`),
  ].filter(Boolean);

  const market = pulses.map(
    ({ role, pulse }) =>
      `MARKET for "${role}": ${pulse.summary} Trend: ${pulse.hiring_trend}. In demand: ${pulse.top_skills.map((s) => s.skill).join(", ")}.` +
      (pulse.typical_pay.text ? ` Pay: ${pulse.typical_pay.text} (source_url: ${pulse.typical_pay.source_url})` : " Pay: unknown."),
  );
  return `PROFILE\n${profile.join("\n")}\n\n${market.join("\n")}`;
}

/** Pay must come from a pulse source; anything else is dropped. */
export function groundCareerFit(fit: CareerFit, pulses: { pulse: MarketPulse }[]): CareerFit {
  const allowed = new Set(pulses.flatMap((p) => [p.pulse.typical_pay.source_url, ...p.pulse.citations.map((c) => c.url)]).filter(Boolean));
  return {
    ...fit,
    roles: fit.roles.map((r) => ({ ...r, typical_pay: r.typical_pay.text && allowed.has(r.typical_pay.source_url) ? r.typical_pay : { text: "", source_url: "" } })),
  };
}

export async function runCareerFit(d: VaultDraft, prefs: Preferences, pulses: { role: string; pulse: MarketPulse }[], userId: string, deps: RunDeps) {
  const res = await runAI(
    {
      task: "career_fit",
      userId,
      schema: careerFitSchema,
      request: { system: CAREER_FIT_SYSTEM, cacheSystem: true, messages: [{ role: "user", content: careerFitInput(d, prefs, pulses) }] },
    },
    deps,
  );
  return { fit: groundCareerFit(res.output, pulses), costUsd: res.costUsd };
}

// ── Career Fit v2 (Phase 7): real job-market stats instead of web research ─────────────

/** v2 roles point at real jobs from the user's own matches (by short ref J1…J12, mapped back after). */
export const careerFitV2Schema = z.object({
  roles: z
    .array(
      z.object({
        title: z.string(),
        seniority: z.enum(["intern", "entry", "mid", "senior", "lead"]),
        likelihood: z.enum(["high", "medium", "low"]),
        why: z.string(),
        gaps: z.array(z.string()).max(5),
        sample_jobs: z.array(z.string()).max(3),
      }),
    )
    .min(1)
    .max(6),
  next_step: z.string(),
});
export type CareerFitV2Raw = z.infer<typeof careerFitV2Schema>;

export type FitDemand = { label: string; total: number; skills: { skill: string; share: number; have: boolean }[] };
export type FitJob = { id: string; title: string; company: string; score: number };

export const CAREER_FIT_V2_SYSTEM = `You tell a job seeker which roles they can realistically get now, based ONLY on their profile and the real job data given.
- Suggest 3–5 roles: their target roles plus close alternatives their profile fits. Be honest: likelihood high / medium / low, judged from their profile, the skills recent jobs ask for, and how well their current matches score.
- why: one or two sentences pointing to specific things in their profile and the data (e.g. "you have Python and SQL, which 56% and 48% of recent data jobs ask for").
- gaps: in-demand skills from the DATA that the profile lacks. List them plainly; never suggest pretending to have them.
- sample_jobs: up to 3 refs (J1, J2…) from YOUR MATCHES that fit that role. Only refs from the list; [] if none fit.
- next_step: one concrete, encouraging sentence.
Never invent numbers, jobs or facts about the person.`;

export function careerFitV2Input(d: VaultDraft, prefs: Preferences, demand: FitDemand[], jobs: FitJob[], matchCount: number): string {
  const profile = careerFitInput(d, prefs, []).split("\n\n")[0];
  const data = demand.map(
    (v) => `DATA: ${v.total} ${v.label} jobs posted in the last 30 days. Skills asked for: ${v.skills.map((s) => `${s.skill} ${Math.round(s.share * 100)}%${s.have ? " (has it)" : ""}`).join(", ")}.`,
  );
  const matches = jobs.map((j, i) => `J${i + 1}: ${j.title} at ${j.company} (match ${j.score}/100)`);
  return `${profile}\n\n${data.join("\n")}\n\nYOUR MATCHES: ${matchCount} jobs in their feed score 50 or more. Best ones:\n${matches.join("\n") || "none yet"}`;
}

/** Maps J-refs back to real job ids; unknown refs are dropped. */
export function groundCareerFitV2(fit: CareerFitV2Raw, jobs: FitJob[]) {
  return {
    next_step: fit.next_step,
    roles: fit.roles.map(({ sample_jobs, ...r }) => ({
      ...r,
      sample_jobs: [...new Set(sample_jobs)]
        .map((ref) => jobs[Number(ref.replace(/^J/i, "")) - 1])
        .filter((j): j is FitJob => Boolean(j)),
    })),
  };
}

export async function runCareerFitV2(d: VaultDraft, prefs: Preferences, demand: FitDemand[], jobs: FitJob[], matchCount: number, userId: string, deps: RunDeps) {
  const res = await runAI(
    {
      task: "career_fit",
      userId,
      schema: careerFitV2Schema,
      request: { system: CAREER_FIT_V2_SYSTEM, cacheSystem: true, messages: [{ role: "user", content: careerFitV2Input(d, prefs, demand, jobs, matchCount) }] },
    },
    deps,
  );
  return { fit: groundCareerFitV2(res.output, jobs), costUsd: res.costUsd };
}
