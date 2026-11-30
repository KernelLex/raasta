import type { ModelRoute, RouteConfig } from "./types";

/**
 * Model IDs live here and nowhere else (BUILD.md §20). Verified against the Models API on 2026-11-28.
 * Claude is Haiku only (owner decision, DECISIONS.md D-025): there is deliberately no Sonnet or Opus entry.
 */
export const MODELS = {
  haiku: "claude-haiku-5-5",
  grok: "grok-4.3",
  grokFallback: "grok-4.7",
  // Groq free plan (D-024). Verified against Groq's /models on 2026-11-28; llama-3.x were shut down 2026-08-16.
  groqFast: "openai/gpt-oss-20b",
  groqLarge: "openai/gpt-oss-120b",
} as const;

const haiku = (maxTokens: number, extra: Partial<ModelRoute> = {}): ModelRoute => ({
  provider: "anthropic",
  model: MODELS.haiku,
  maxTokens,
  effort: "low",
  ...extra,
});
/** The heavier tasks (long structured output, writing) that used to run on Sonnet: Haiku at medium effort (D-025). */
const careful = (maxTokens: number, extra: Partial<ModelRoute> = {}): ModelRoute =>
  haiku(maxTokens, { effort: "medium", ...extra });
const grok = (maxTokens: number, extra: Partial<ModelRoute> = {}): ModelRoute => ({
  provider: "xai",
  model: MODELS.grok,
  maxTokens,
  ...extra,
});
/** Groq routes use strict structured outputs; each model has its own free daily allowance. */
const groq = (model: string, maxTokens: number): ModelRoute => ({ provider: "groq", model, maxTokens });

/**
 * Task → model routing (BUILD.md §8.1). Grok tasks carry a Claude fallback, which is also
 * what runs while XAI_ENABLED=false (DECISIONS.md D-003).
 */
export const ROUTES = {
  // Phase 0 smoke tests
  ping: haiku(512),
  ping_grok: { ...grok(512), fallback: haiku(512) },

  parse_resume: careful(16_000, { structured: "prompt" }),
  missing_info_suggest: haiku(2_000),
  resume_score_rubric: careful(4_000),
  career_fit: careful(8_000),
  jd_extract: haiku(4_000),
  skill_normalize: haiku(2_000),
  // Speed (D-031): low effort on the tailoring chain. Most of its wait was hidden thinking; provenance is checked
  // in code, and the fit to one page is deterministic (no AI trim pass).
  tailor_resume: haiku(16_000, { structured: "prompt" }),
  recruiter_critique: { ...grok(4_000), fallback: haiku(4_000) },
  apply_critique_fixes: haiku(6_000, { structured: "prompt" }), // a patch of changed bullets, not the whole resume
  job_match_explain: haiku(1_500),
  market_pulse: {
    ...grok(4_000, { tools: ["web_search", "x_search"], maxToolUses: 3 }),
    // Haiku + web search: ~10x cheaper than Sonnet for this research, within the $10/month cap (D-012).
    fallback: haiku(4_000, { tools: ["web_search"], maxToolUses: 3, effort: "medium" }),
  },
  // Haiku + web search keeps a roadmap around 2–4¢ inside the $10/month cap (D-017).
  learning_roadmap: haiku(8_000, { tools: ["web_search"], maxToolUses: 5, effort: "medium" }),
  external_job_fetch: haiku(8_000, { tools: ["web_fetch"], maxToolUses: 2 }),
  external_job_parse: haiku(8_000),
  application_answers: haiku(3_000),
  cover_letter: careful(4_000),
  cold_email: careful(2_000),
  linkedin_note: careful(1_000),
  // Short and fully grounded (numbers are checked): Haiku is enough (D-019).
  salary_explain: haiku(1_000),
  salary_web_data: { ...grok(3_000, { tools: ["web_search"], maxToolUses: 3 }), fallback: haiku(6_000, { tools: ["web_search"], maxToolUses: 4, effort: "medium" }) },
  company_intel: {
    ...grok(6_000, { tools: ["web_search", "x_search"], maxToolUses: 4 }),
    // Haiku + web search: a shared, cached brief for about 4¢ instead of ~15¢ (D-020).
    fallback: haiku(8_000, { tools: ["web_search"], maxToolUses: 4, effort: "medium" }),
  },
  interview_prep: haiku(10_000, { structured: "prompt" }),
  // Fast, per-answer feedback; the better version is checked against the vault (D-020).
  interview_feedback: haiku(3_000, { effort: "medium" }),
  github_project_draft: haiku(2_000),
  form_answer: haiku(1_500),
  form_answer_long: careful(3_000),
  // Harvester (Phase 3b, D-024): Groq's free plan only, never a paid fallback. When the free allowance runs out
  // the posts wait for the next day. Matching a post to its official listing is deterministic (no AI).
  post_extract: { ...groq(MODELS.groqFast, 3_000), fallback: groq(MODELS.groqLarge, 3_000) },
  scam_judge: { ...groq(MODELS.groqLarge, 1_000), fallback: groq(MODELS.groqFast, 1_000) },
} satisfies Record<string, RouteConfig>;

export type TaskName = keyof typeof ROUTES;

/**
 * The routes to try, in order. A disabled provider is skipped: a Grok task with XAI_ENABLED=false goes
 * straight to its Claude fallback, and a Groq task without GROQ_API_KEY has no route at all.
 */
export function resolveRoutes(task: TaskName, opts: { xaiEnabled: boolean; groqEnabled?: boolean }): ModelRoute[] {
  const config: RouteConfig = ROUTES[task];
  const { fallback, ...primary } = config;
  return [primary, ...(fallback ? [fallback] : [])].filter(
    (r) => (r.provider !== "xai" || opts.xaiEnabled) && (r.provider !== "groq" || Boolean(opts.groqEnabled)),
  );
}

/** Every route a task can take (primary and fallback), enabled or not. Used to decide whether a task can cost money. */
export function allRoutes(task: string): ModelRoute[] | null {
  if (!Object.hasOwn(ROUTES, task)) return null;
  const { fallback, ...primary } = ROUTES[task as TaskName] as RouteConfig;
  return [primary, ...(fallback ? [fallback] : [])];
}
