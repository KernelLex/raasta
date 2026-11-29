import { readableText } from "./text";

/**
 * Free keyword prefilter (BUILD.md §9A.4 step 2). Posts that clearly aren't job posts never reach the model, so
 * Groq's free allowance goes to real jobs. Scam-looking job posts DO pass: they get labelled, not skipped.
 */
const POSITIVE =
  /\b(hiring|we'?re hiring|is hiring|apply|application|batch|lpa|ctc|stipend|salary|package|intern(ship)?s?|walk[- ]?in|off[- ]?campus|on[- ]?campus|vacanc(y|ies)|openings?|recruit(ment|ing)?|job|role|position|fresher|freshers|experience|eligib(le|ility)|graduates?|b\.?tech|b\.?e\b|mca|bca|b\.?sc|mba|engineer|developer|analyst|trainee|associate|careers?)\b/i;

/** Clearly not a job: courses, webinars, quizzes, giveaways, memes, channel housekeeping. */
const NEGATIVE =
  /\b(course|bootcamp|masterclass|webinar|workshop|enrol+(ment)?|certification program|use (my |the )?code|coupon|discount|% off|giveaway|quiz|poll|meme|interview questions?|cheat ?sheet|roadmap|free notes|pdf notes|resume template|join (our|the) (channel|group)|subscribe now)\b/i;

/** A job word must appear on its own merits, not just a stray "role" in a course ad. */
const STRONG = /\b(hiring|apply|vacanc|opening|recruit|walk[- ]?in|off[- ]?campus|stipend|ctc|lpa|batch|eligib|intern)/i;
/** Hiring signals strong enough to outweigh course words ("apply now for our course" is still a course). */
const HIRING = /\b(hiring|vacanc|opening|recruit|walk[- ]?in|off[- ]?campus|stipend|ctc|lpa|batch|eligib)/i;

/** India-or-worldwide relevance, for sources that aren't India-focused (HN, global feeds). */
const INDIA_OR_ANYWHERE =
  /\b(india|indian|bengaluru|bangalore|mumbai|delhi|ncr|gurgaon|gurugram|noida|hyderabad|chennai|pune|kolkata|ahmedabad|kochi|jaipur|chandigarh|indore|coimbatore|remote[^.\n]{0,40}(worldwide|anywhere|global|apac|asia)|(worldwide|anywhere|global)[^.\n]{0,30}remote|ist\b|utc\+5:?30)/i;

export type PrefilterResult = { pass: true } | { pass: false; reason: "too_short" | "not_a_job" | "course_or_promo" | "not_india_relevant" };

/**
 * hiringThread: every post is a job by definition (HN "Who is hiring?" comments read "Company | Role | Place"
 * with no hiring words), so only relevance is checked.
 */
export function prefilter(rawText: string, opts: { requireIndiaRelevance?: boolean; hiringThread?: boolean } = {}): PrefilterResult {
  const text = readableText(rawText);
  if (text.length < 40) return { pass: false, reason: "too_short" };
  if (!opts.hiringThread) {
    if (NEGATIVE.test(text) && !HIRING.test(text)) return { pass: false, reason: "course_or_promo" };
    if (!POSITIVE.test(text) || !STRONG.test(text)) return { pass: false, reason: "not_a_job" };
  }
  if (opts.requireIndiaRelevance && !INDIA_OR_ANYWHERE.test(text)) return { pass: false, reason: "not_india_relevant" };
  return { pass: true };
}
