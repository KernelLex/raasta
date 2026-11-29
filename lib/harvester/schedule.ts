import type { Tier } from "./types";

/**
 * Freshness and adaptive polling (BUILD.md §9A.6). Minutes per tier; the harvester tick runs every 30 minutes,
 * so tier A's floor is one tick.
 */
export const TIER_RANGE: Record<Tier, { min: number; max: number }> = {
  A: { min: 30, max: 60 },
  B: { min: 120, max: 360 },
  C: { min: 1_440, max: 2_880 },
  D: { min: 10_080, max: 43_200 },
};

/** Busy sources speed up (×0.7), quiet ones slow down (×1.5), always within the tier's range. */
export function nextInterval(tier: Tier, current: number, newItems: number): number {
  const { min, max } = TIER_RANGE[tier];
  const base = Math.min(max, Math.max(min, current || min));
  const next = newItems > 0 ? Math.max(min, base * 0.7) : Math.min(max, base * 1.5);
  return Math.round(next);
}

/** Failing sources back off: 1, 2, 4 … hours, at most a day. */
export function failureBackoffMinutes(consecutiveFailures: number): number {
  return Math.min(1_440, 60 * 2 ** Math.max(0, consecutiveFailures - 1));
}

/** Candidates are polled once a day during their 7-day trial (§9A.3). */
export const CANDIDATE_INTERVAL_MIN = 1_440;
export const CANDIDATE_TRIAL_DAYS = 7;

/**
 * Candidate promotion (§9A.3): after the trial, keep sources that post jobs often and rarely post scams.
 * Thresholds are deliberately simple; the admin panel shows the numbers behind each decision.
 */
export function candidateDecision(s: { ageDays: number; posts: number; jobPosts: number; scams: number }): "promote" | "pause" | "wait" {
  if (s.ageDays < CANDIDATE_TRIAL_DAYS) return "wait";
  if (s.posts < 5) return "pause";
  const yieldRate = s.jobPosts / s.posts;
  const scamRate = s.jobPosts ? s.scams / s.jobPosts : 0;
  return yieldRate >= 0.3 && scamRate <= 0.2 ? "promote" : "pause";
}
