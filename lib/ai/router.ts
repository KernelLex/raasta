import type { ModelRoute, RouteConfig } from "./types";

/** Model IDs live here and nowhere else (BUILD.md §20). Verified against the Models API on 2026-11-28. */
export const MODELS = {
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
  grok: "grok-4.3",
  grokFallback: "grok-4.7",
} as const;

const sonnet = (maxTokens: number, extra: Partial<ModelRoute> = {}): ModelRoute => ({
  provider: "anthropic",
  model: MODELS.sonnet,
  maxTokens,
  effort: "medium",
  ...extra,
});
const haiku = (maxTokens: number, extra: Partial<ModelRoute> = {}): ModelRoute => ({
  provider: "anthropic",
  model: MODELS.haiku,
  maxTokens,
  effort: "low",
  ...extra,
});
const grok = (maxTokens: number, extra: Partial<ModelRoute> = {}): ModelRoute => ({
  provider: "xai",
  model: MODELS.grok,
  maxTokens,
  ...extra,
});

/**
 * Task → model routing (BUILD.md §8.1). Grok tasks carry a Claude fallback, which is also
 * what runs while XAI_ENABLED=false (DECISIONS.md D-003).
 */
export const ROUTES = {
  // Phase 0 smoke tests
  ping: haiku(512),
  ping_grok: { ...grok(512), fallback: haiku(512) },

  parse_resume: sonnet(16_000, { structured: "prompt" }),
  missing_info_suggest: haiku(2_000),
  resume_score_rubric: sonnet(4_000),
  career_fit: sonnet(8_000),
  jd_extract: haiku(4_000),
  skill_normalize: haiku(2_000),
  tailor_resume: sonnet(16_000, { structured: "prompt" }),
  trim_to_one_page: sonnet(12_000, { structured: "prompt" }),
  recruiter_critique: { ...grok(4_000), fallback: sonnet(4_000) },
  apply_critique_fixes: sonnet(16_000, { structured: "prompt" }),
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
  application_answers: haiku(3_000, { effort: "medium" }),
  cover_letter: sonnet(4_000),
  cold_email: sonnet(2_000),
  linkedin_note: sonnet(1_000),
  // Short and fully grounded (numbers are checked): Haiku is enough (D-019).
  salary_explain: haiku(1_000),
  salary_web_data: { ...grok(3_000, { tools: ["web_search"], maxToolUses: 3 }), fallback: haiku(6_000, { tools: ["web_search"], maxToolUses: 4, effort: "medium" }) },
  company_intel: {
    ...grok(6_000, { tools: ["web_search", "x_search"], maxToolUses: 4 }),
    // Haiku + web search: a shared, cached brief for about 4¢ instead of ~15¢ (D-020).
    fallback: haiku(8_000, { tools: ["web_search"], maxToolUses: 4, effort: "medium" }),
  },
  interview_prep: sonnet(10_000, { structured: "prompt" }),
  // Fast, per-answer feedback; the better version is checked against the vault (D-020).
  interview_feedback: haiku(3_000, { effort: "medium" }),
  github_project_draft: haiku(2_000),
  form_answer: haiku(1_500),
  form_answer_long: sonnet(3_000),
  post_extract: haiku(4_000),
  official_link_match: haiku(1_500),
  scam_judge: { ...haiku(1_500), fallback: sonnet(1_500) },
} satisfies Record<string, RouteConfig>;

export type TaskName = keyof typeof ROUTES;

/**
 * The routes to try, in order. A disabled provider is skipped, so a Grok task with
 * XAI_ENABLED=false goes straight to its Claude fallback.
 */
export function resolveRoutes(task: TaskName, opts: { xaiEnabled: boolean }): ModelRoute[] {
  const config: RouteConfig = ROUTES[task];
  const { fallback, ...primary } = config;
  return [primary, ...(fallback ? [fallback] : [])].filter((r) => r.provider !== "xai" || opts.xaiEnabled);
}
